/* chat-ui.js — 프로젝트 대화 공통 화면 (2026-12-12, 3.0.0 공개 예정)
 *   쓰는 곳: chat.html(방 목록 + 방) · project.html 프로젝트 상세 「대화」 탭(방 하나). 전역 ChatUI.
 *   Babel 없이 React.createElement 로만 쓴다(두 화면 어디서나 그대로 불러온다).
 *   DB(docs/chat/sql/02_apply.sql): chat_messages(읽기·쓰기 = 직원, 수정·삭제 = 함수) · chat_room_list · chat_mark_read ·
 *     chat_set_mute · chat_notice_ack · chat_edit · chat_delete. 쓰는 사람·시각·멘션 정리·참여인원 추가(역할 'chat')는 DB 트리거가 한다.
 *   실시간 = Supabase Realtime(chat_messages 변경) 채널 하나를 화면 안에서 같이 쓴다(hub). 화면이 숨으면 끊고, 다시 보이면 다시 읽는다.
 *     연결이 안 되면 CHAT.POLL_SECONDS 마다 다시 읽는다.
 *   파일 = 데스크탑 앱 명령 desk_chat_attach · desk_chat_open 만(docs/chat/desktop-contract.md). 웹은 NAS 경로를 만들지 않는다.
 *     웹 브라우저·휴대폰은 첨부할 수 없고(안내), 링크는 경로 복사만.
 *   회사 값·문구는 config.js CHAT · DESKTOP_APP_NAME · PROJECT_PM 에서.
 */
(function (global) {
  'use strict';
  var React = global.React;
  if (!React) return;
  var h = React.createElement;
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useMemo = React.useMemo;
  var useLayoutEffect = React.useLayoutEffect || React.useEffect;
  var S = global.Sysbar || null;

  function C() { return (global.APP_CONFIG && global.APP_CONFIG.CHAT) || {}; }
  function APPNAME() { return (global.APP_CONFIG && global.APP_CONFIG.DESKTOP_APP_NAME) || '데스크탑 앱'; }
  function MAXLEN() { return C().MAX_LEN || 4000; }
  function PAGE() { return Math.max(20, C().PAGE_SIZE || 60); }
  function LIMIT_MSG() { return ((window.APP_CONFIG && window.APP_CONFIG.ADMIN_TEAM_NAME) || '관리팀') + '만 쓸 수 있어요. 읽기는 누구나 할 수 있어요.'; }
  function ROLE_CHAT() { return C().MEMBER_ROLE_LABEL || '대화 참여'; }
  var PREFIX = (global.APP_CONFIG && global.APP_CONFIG.SESSION_PREFIX) || 'kwanbo';

  // ── 시각 ──
  // Realtime 이 주는 시각은 '2026-12-12T03:04:05.123456+00' 모양일 수 있다 → ':00' 을 붙여 브라우저가 읽게
  function fixTs(v) {
    if (!v || typeof v !== 'string') return v;
    var s = v.replace(' ', 'T');
    if (/[+-]\d{2}$/.test(s)) s += ':00';
    return s;
  }
  // 순서 비교용 숫자(마이크로초까지 — 같은 밀리초 안 글도 순서대로)
  function tsNum(v) {
    if (!v) return 0;
    var s = fixTs(String(v));
    var m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
    if (!m) { var t = Date.parse(s); return isNaN(t) ? 0 : t * 1000; }
    var frac = ((m[2] || '') + '000000').slice(0, 6);
    var tz = m[3] || 'Z';
    if (/^[+-]\d{4}$/.test(tz)) tz = tz.slice(0, 3) + ':' + tz.slice(3);
    var base = Date.parse(m[1] + tz);
    return isNaN(base) ? 0 : base * 1000 + (parseInt(frac, 10) % 1000);
  }
  function dt(v) { return (S && S.dtText) ? S.dtText(fixTs(v)) : String(v || '').replace('T', ' ').slice(0, 16); }
  function dDate(v) { return (S && S.dtDate) ? S.dtDate(fixTs(v)) : String(v || '').slice(0, 10); }
  function hm(v) { var t = dt(v); return t.length >= 16 ? t.slice(11, 16) : ''; }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function dateLabel(ds) {
    var p = String(ds || '').split('-');
    if (p.length < 3) return ds || '';
    var w = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
    return p[0] + '년 ' + (+p[1]) + '월 ' + (+p[2]) + '일 (' + WD[w] + ')';
  }
  function todayKst() { return dDate(new Date().toISOString()); }
  // 목록용: 오늘 = HH:mm, 올해 = M.D, 그 밖 = YY.M.D
  function shortTime(v) {
    if (!v) return '';
    var d = dDate(v), t = todayKst();
    if (d === t) return hm(v);
    if (d.slice(0, 4) === t.slice(0, 4)) return (+d.slice(5, 7)) + '.' + (+d.slice(8, 10));
    return d.slice(2, 4) + '.' + (+d.slice(5, 7)) + '.' + (+d.slice(8, 10));
  }

  // ── 글자 ──
  function cut(t, n) { t = String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  function fmtSize(n) {
    if (n == null || isNaN(n)) return '';
    n = Number(n);
    if (n < 1024) return n + 'B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + 'KB';
    if (n < 1073741824) return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB';
    return (n / 1073741824).toFixed(1) + 'GB';
  }
  // 오류 문구: DB 함수·트리거가 낸 한국어 안내(22023 · P0002 · 42501)는 그대로, 그 밖은 공통 문구
  function errText(e, fb) {
    var msg = (e && (e.message || e.msg)) || '';
    var code = String((e && e.code) || '');
    if (msg && /[가-힣]/.test(msg) && (code === '22023' || code === 'P0002' || code === '42501')) return msg;
    if (S && S.describeError) { try { return S.describeError(e) || fb; } catch (x) {} }
    return msg || fb || '처리하지 못했어요.';
  }
  function roleText(role) {
    if (role === 'pm') return 'PM';
    if (role === 'support') return '서포트';
    if (role === 'chat') return ROLE_CHAT();
    if (role === 'contractor') return '기술지원';
    return role || '';
  }
  var AV_COLORS = ['#2563eb', '#0891b2', '#059669', '#7c3aed', '#db2777', '#ea580c', '#4d7c0f', '#0f766e'];
  function avColor(id) {
    var s = String(id || ''), n = 0;
    for (var i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 9973;
    return AV_COLORS[n % AV_COLORS.length];
  }
  function fileIcon(a) {
    if (a && a.kind === 'folder') return '📁';
    var ext = String((a && a.name) || '').split('.').pop().toLowerCase();
    if (/^(dwg|dxf|dgn)$/.test(ext)) return '📐';
    if (ext === 'pdf') return '📕';
    if (/^(xls|xlsx|xlsm|csv)$/.test(ext)) return '📊';
    if (/^(jpg|jpeg|png|gif|bmp|tif|tiff|heic)$/.test(ext)) return '🖼';
    if (/^(zip|7z|rar|alz|egg)$/.test(ext)) return '🗜';
    return '📄';
  }

  // ── 알림 띠(작은 토스트) ──
  var _toastEl = null, _toastT = null;
  function toast(msg, bad) {
    if (!msg) return;
    if (!_toastEl) {
      _toastEl = document.createElement('div');
      _toastEl.setAttribute('role', 'status');
      _toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(_toastEl);
    }
    _toastEl.textContent = msg;
    _toastEl.className = 'cu-toast on' + (bad ? ' bad' : '');
    clearTimeout(_toastT);
    _toastT = setTimeout(function () { if (_toastEl) _toastEl.className = 'cu-toast'; }, bad ? 5000 : 2600);
  }
  function copyText(t) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    }
    if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  // ── 직원 목록(이름·멘션 후보) — 화면에 한 번 ──
  var _usersP = null;
  function loadUsers(sb) {
    if (!_usersP) {
      _usersP = sb.from('users').select('id,name,role,team_id,auth_id,leave_date,must_change_pw,must_change_id').order('name')
        .then(function (r) { if (r.error) { _usersP = null; return []; } return r.data || []; },
              function () { _usersP = null; return []; });
    }
    return _usersP;
  }
  // 대화를 쓸 수 있는 직원 — DB chat_user_ok 와 같은 판정(멘션 후보·참여자 표시)
  function canChat(u) {
    if (!u || !u.auth_id || u.role === 'contractor' || u.must_change_pw || u.must_change_id) return false;
    return !u.leave_date || u.leave_date >= todayKst();
  }

  // ── 메시지 행 정리 ──
  function parsePgArr(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === 'string' && v) return v.replace(/^\{|\}$/g, '').split(',').filter(Boolean);
    return [];
  }
  function normRow(r) {
    if (!r) return r;
    var o = {};
    for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) o[k] = r[k];
    o.created_at = fixTs(o.created_at); o.edited_at = fixTs(o.edited_at); o.deleted_at = fixTs(o.deleted_at);
    o.mentions = parsePgArr(o.mentions);
    if (typeof o.attachments === 'string') { try { o.attachments = JSON.parse(o.attachments); } catch (e) { o.attachments = []; } }
    if (!Array.isArray(o.attachments)) o.attachments = [];
    return o;
  }
  function upsertRow(cur, row) {
    for (var j = cur.length - 1; j >= 0; j--) {
      if (cur[j].id === row.id) { var c = cur.slice(); c[j] = row; return c; }
    }
    var n = tsNum(row.created_at), out = cur.slice(), k = out.length;
    while (k > 0 && tsNum(out[k - 1].created_at) > n) k--;
    out.splice(k, 0, row);
    return out;
  }
  // base 와 fresh 를 합친다(같은 id 는 fresh 가 이김), 시각순
  function mergeRows(base, fresh) {
    var map = {}, out = [];
    base.concat(fresh).forEach(function (r) { map[r.id] = r; });
    for (var id in map) if (Object.prototype.hasOwnProperty.call(map, id)) out.push(map[id]);
    out.sort(function (a, b) { return tsNum(a.created_at) - tsNum(b.created_at); });
    return out;
  }
  // 본문의 @이름 → 직원 id. 같은 자리에서는 가장 긴 이름이 이긴다(「이규」와 「이규민」). 같은 이름이 둘 이상이면 자동 완성으로 고른 사람만
  function findMentions(body, cands, picked) {
    var list = cands.slice().sort(function (a, b) { return b.name.length - a.name.length; });
    var out = [], seen = {};
    var i = body.indexOf('@');
    while (i >= 0) {
      var rest = body.slice(i + 1);
      for (var k = 0; k < list.length; k++) {
        var c = list[k];
        if (!c.name || rest.indexOf(c.name) !== 0) continue;
        var same = list.filter(function (x) { return x.name === c.name; });
        var take = same.length > 1 ? same.filter(function (x) { return picked && picked[x.id]; }) : same;
        take.forEach(function (x) { if (!seen[x.id]) { seen[x.id] = 1; out.push(x.id); } });
        break;
      }
      i = body.indexOf('@', i + 1);
    }
    return out.slice(0, 30);
  }
  // 본문 그리기: 줄바꿈 그대로 + @멘션 강조 + http(s) 링크(그 밖 주소는 글자 그대로)
  function renderBody(body, names, myName) {
    var out = [], buf = '', i = 0, k = 0;
    function pushText(t) {
      var re = /https?:\/\/[^\s<>"'`]+/g, last = 0, m;
      while ((m = re.exec(t))) {
        var url = m[0].replace(/[),.;:!?\]]+$/, '');
        if (m.index > last) out.push(t.slice(last, m.index));
        out.push(h('a', { key: 'u' + (k++), href: url, target: '_blank', rel: 'noopener noreferrer' }, url));
        last = m.index + url.length;
        re.lastIndex = last;
      }
      if (last < t.length) out.push(t.slice(last));
    }
    function flush() { if (buf) { pushText(buf); buf = ''; } }
    while (i < body.length) {
      if (body.charAt(i) === '@' && names.length) {
        var rest = body.slice(i + 1), hit = null;
        for (var j = 0; j < names.length; j++) { if (rest.indexOf(names[j]) === 0) { hit = names[j]; break; } }
        if (hit) {
          flush();
          out.push(h('span', { key: 'm' + (k++), className: 'cu-at' + (hit === myName ? ' me' : '') }, '@' + hit));
          i += hit.length + 1;
          continue;
        }
      }
      buf += body.charAt(i);
      i++;
    }
    flush();
    return out;
  }
  function msgSnippet(m) {
    if (!m) return '이전 메시지';
    if (m.deleted) return '삭제된 메시지';
    if (m.kind === 'file') {
      var names = (m.attachments || []).map(function (a) { return a.name; }).join(', ');
      return '📎 ' + cut(names || '파일', 40) + (m.body ? ' — ' + cut(m.body, 40) : '');
    }
    return cut(m.body, 80);
  }

  // ── 데스크탑 앱(관보ERP) 다리 — 앱 3.0.0 이 features 에 'chat' 을 넣어 주면 첨부·열기를 쓴다 ──
  var desk = {
    on: function () { return !!(S && S.isDesktopApp && S.isDesktopApp()); },
    _feat: null,
    features: function () {
      if (C().ATTACH === false || !desk.on() || !S.deskInvoke) return Promise.resolve(false);
      if (!desk._feat) {
        desk._feat = S.deskInvoke('desk_config').then(function (c) {
          var f = c && c.features;
          return !!(f && typeof f.indexOf === 'function' && f.indexOf('chat') >= 0);
        }, function () { return false; });
      }
      return desk._feat;
    },
    // req = { projectId, mgmtNo, folderName, pick: 'files'|'folder'|'drop', dropToken } → { ok, items, folder } 또는 { ok:false, code, message }
    attach: function (req) { return S.deskInvoke('desk_chat_attach', { req: req }); },
    // 끌어다 놓은 파일 → 앱에 파일 객체만 넘긴다(웹은 경로를 모른다). 앱이 경로를 보관하고 __kbDeskDrop({ token, count, names }) 로 답한다.
    //   WebView2 의 postMessageWithAdditionalObjects — 앱은 맨 위 창(ERP 셸)의 메시지만 받는다.
    drop: function (files) {
      var top = global;
      try { if (S && S.isEmbed && S.isEmbed()) top = global.parent; } catch (e) {}
      try {
        var wv = top.chrome && top.chrome.webview;
        if (!wv || !wv.postMessageWithAdditionalObjects) return false;
        wv.postMessageWithAdditionalObjects({ kbDrop: 1 }, files);
        return true;
      } catch (e) { if (S && S.logError) S.logError(e, '끌어다 놓기'); return false; }
    },
    // req = { path, mode: 'reveal'|'fetch' } → { ok, dest } 또는 { ok:false, code, message }
    open: function (req) { return S.deskInvoke('desk_chat_open', { req: req }); },
  };
  // 용역 폴더 이름은 DB 함수 한 곳에서만 만든다(project_folder_names — docs/project-folder/README.md). 앱은 폴더가 없을 때만 이 이름으로 만든다.
  function folderName(sb, pid) {
    return Promise.resolve(sb.from('projects').select('mgmt_no,name,client_short').eq('id', pid).maybeSingle()).then(function (r) {
      if (r.error || !r.data) throw r.error || new Error('용역을 찾을 수 없어요.');
      return sb.rpc('project_folder_names', { p_rows: [{ k: 'p', no: r.data.mgmt_no, short: r.data.client_short || '', name: r.data.name || '' }] });
    }).then(function (r) {
      var f = !r.error && r.data && r.data[0] && r.data[0].folder;
      if (!f) throw r.error || new Error('폴더 이름을 만들지 못했어요.');
      return f;
    });
  }
  function deskErr(res, fb) {
    var m = {
      no_nas:    '사무실 네트워크에서만 첨부할 수 있어요(NAS 에 연결되지 않음).',
      no_mgmt:   '관리번호 부여 후 첨부할 수 있어요.',
      no_folder: 'NAS 에서 이 용역 폴더를 찾거나 만들지 못했어요.',
      outside:   '이 경로는 열 수 없어요(회사 NAS 경로가 아님).',
      not_found: '파일을 찾을 수 없어요(옮겨졌거나 지워졌을 수 있어요).',
      too_many:  '한 번에 첨부할 수 있는 개수를 넘었어요.',
    };
    return (res && (m[res.code] || res.message)) || fb;
  }

  // 지금 눈에 보이는 화면인가 — ERP 셸의 가려진 탭(iframe display:none)은 visibilityState 가 visible 이라 따로 본다.
  //   탭을 바꾸면 셸이 이 창에 'kb-tab' 이벤트를 보낸다.
  function viewHidden() {
    if (document.visibilityState === 'hidden') return true;
    try { var fe = global.frameElement; return !!(fe && !fe.getClientRects().length); } catch (e) { return false; }
  }

  // ── 실시간(hub): 화면 안에서 채널 하나를 같이 쓴다 ──
  var _hub = null;
  function hub(sb) {
    if (_hub && _hub.sb === sb) return _hub;
    var H = { sb: sb, ls: [], ch: null, st: 'off', poll: null, wait: null };
    function emit(type, row) {
      H.ls.slice().forEach(function (f) { try { f(type, row); } catch (e) { if (S && S.logError) S.logError(e, '대화 실시간'); } });
    }
    function startPoll() {
      if (H.poll || !H.ls.length) return;
      var sec = Math.max(15, C().POLL_SECONDS || 60);
      H.poll = setInterval(function () { if (document.visibilityState !== 'hidden') emit('RESYNC'); }, sec * 1000);
    }
    function stopPoll() { if (H.poll) { clearInterval(H.poll); H.poll = null; } }
    function open() {
      if (H.ch || !H.ls.length || document.visibilityState === 'hidden') return;
      if (!sb.channel) { startPoll(); return; }
      try {
        var ch = sb.channel('chat-' + Math.random().toString(36).slice(2, 10));
        H.ch = ch;
        ch.on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, function (p) {
          var row = p && p.new && p.new.id ? p.new : null;
          if (row && (p.eventType === 'INSERT' || p.eventType === 'UPDATE')) emit(p.eventType, normRow(row));
        }).subscribe(function (status) {
          if (H.ch !== ch) return;   // 이미 끊은 채널
          H.st = status;
          if (status === 'SUBSCRIBED') { stopPoll(); clearTimeout(H.wait); }
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') startPoll();
        });
        clearTimeout(H.wait);
        H.wait = setTimeout(function () { if (H.ch === ch && H.st !== 'SUBSCRIBED') startPoll(); }, 10000);
      } catch (e) { H.ch = null; startPoll(); }
    }
    function close() {
      clearTimeout(H.wait); stopPoll();
      if (H.ch) { var c = H.ch; H.ch = null; try { sb.removeChannel(c); } catch (e) {} }
      H.st = 'off';
    }
    document.addEventListener('visibilitychange', function () {
      if (!H.ls.length) return;
      if (document.visibilityState === 'hidden') close();
      else { open(); emit('RESYNC'); }
    });
    H.on = function (f) {
      H.ls.push(f);
      open();
      return function () {
        H.ls = H.ls.filter(function (x) { return x !== f; });
        if (!H.ls.length) close();
      };
    };
    _hub = H;
    return H;
  }

  // ── 첫 안내(계정에 한 번) ──
  function NoticeGate(props) {
    var sb = props.sb, user = props.user;
    var key = PREFIX + '_chat_notice_' + (user && user.id);
    var init = (function () { try { return localStorage.getItem(key) ? 'ok' : 'check'; } catch (e) { return 'check'; } })();
    var st = useState(init), state = st[0], setState = st[1];
    var bz = useState(false), busy = bz[0], setBusy = bz[1];
    useEffect(function () {
      if (state !== 'check' || !user) return;
      var alive = true;
      sb.from('chat_prefs').select('notice_ack_at').eq('user_id', user.id).maybeSingle().then(function (r) {
        if (!alive) return;
        if (!r.error && r.data && r.data.notice_ack_at) {
          try { localStorage.setItem(key, '1'); } catch (e) {}
          setState('ok');
        } else setState('need');
      }, function () { if (alive) setState('need'); });
      return function () { alive = false; };
    }, []);
    function ack() {
      setBusy(true);
      sb.rpc('chat_notice_ack').then(function (r) {
        setBusy(false);
        if (r.error) { toast(errText(r.error, '확인을 저장하지 못했어요.'), true); return; }
        try { localStorage.setItem(key, '1'); } catch (e) {}
        setState('ok');
      }, function (e) { setBusy(false); toast(errText(e, '확인을 저장하지 못했어요.'), true); });
    }
    if (state === 'ok') return props.children;
    if (state === 'check') return h('div', { className: 'cu-wait' }, '불러오는 중…');
    return h('div', { className: 'cu-notice' },
      h('div', { className: 'cu-notice-box', role: 'dialog', 'aria-labelledby': 'cu-notice-t' },
        h('div', { id: 'cu-notice-t', className: 'cu-notice-t' }, C().NOTICE_TITLE || '프로젝트 대화 안내'),
        h('p', null, C().NOTICE_TEXT || '프로젝트 대화는 회사 업무 기록이며 전 직원·관리자가 볼 수 있습니다.'),
        h('button', { type: 'button', className: 'btn btn-primary btn-block', onClick: ack, disabled: busy, autoFocus: true }, busy ? '저장 중…' : '확인')));
  }

  // ── 방 목록 ──
  //   props: rooms(chat_room_list 행) · sel · onSel(id) · tab('mine'|'all') · onTab · q · onQ · loading · err
  function statusChip(st) {
    if (!st || st === '진행중') return null;
    return h('span', { className: 'cu-st' }, st);
  }
  function sortRooms(list) {
    return list.slice().sort(function (a, b) {
      var ta = a.last_at ? tsNum(a.last_at) : 0, tb = b.last_at ? tsNum(b.last_at) : 0;
      if (ta !== tb) return tb - ta;
      var aa = a.status === '진행중' ? 0 : 1, bb = b.status === '진행중' ? 0 : 1;
      if (aa !== bb) return aa - bb;
      var na = a.mgmt_no || '', nb = b.mgmt_no || '';
      if (na !== nb) return na < nb ? 1 : -1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });
  }
  function roomBadge(r) {
    var u = (r.is_member && !r.muted) ? (r.unread || 0) : 0;
    return { u: u, m: r.mentions || 0 };
  }
  function RoomList(props) {
    var rooms = props.rooms || [], tab = props.tab || 'mine', q = (props.q || '').trim().toLowerCase();
    var mine = rooms.filter(function (r) { return r.is_member; });
    var base = tab === 'mine' ? mine : rooms;
    var list = sortRooms(base.filter(function (r) {
      if (!q) return true;
      return String(r.name || '').toLowerCase().indexOf(q) >= 0 || String(r.mgmt_no || '').toLowerCase().indexOf(q) >= 0;
    }));
    function sum(arr) { var n = 0; arr.forEach(function (r) { var b = roomBadge(r); n += b.u || b.m; }); return n; }
    var nMine = sum(mine), nAll = sum(rooms);
    function tabBtn(key, label, n) {
      return h('button', { key: key, type: 'button', role: 'tab', 'aria-selected': tab === key ? 'true' : 'false',
        className: 'cu-tab' + (tab === key ? ' on' : ''), onClick: function () { props.onTab(key); } },
        label, n ? h('span', { className: 'cu-badge' }, n > 99 ? '99+' : n) : null);
    }
    return h('div', { className: 'cu-rl' },
      h('div', { className: 'cu-rl-top' },
        h('div', { className: 'cu-tabs', role: 'tablist' },
          tabBtn('mine', '내 방', nMine), tabBtn('all', '전체', nAll)),
        h('input', { className: 'cu-q', type: 'search', value: props.q || '', placeholder: '용역명 · 관리번호 찾기',
          'aria-label': '방 찾기', onChange: function (e) { props.onQ(e.target.value); } })),
      h('div', { className: 'cu-rooms', role: 'list' },
        props.err ? h('div', { className: 'cu-err' }, props.err)
        : props.loading ? h('div', { className: 'cu-wait' }, '불러오는 중…')
        : !list.length ? h('div', { className: 'cu-empty' },
            q ? '찾는 방이 없어요.' : tab === 'mine' ? '참여 중인 방이 없어요. 「전체」에서 용역을 골라 대화할 수 있어요.' : '용역이 없어요.')
        : list.map(function (r) {
            var b = roomBadge(r);
            var last = r.last_id ? ((r.last_author ? r.last_author + ': ' : '') + (r.last_body || '')) : '아직 대화가 없어요';
            var off = r.status && r.status !== '진행중';
            return h('button', { key: r.project_id, type: 'button', role: 'listitem',
              className: 'cu-r' + (props.sel === r.project_id ? ' on' : '') + (off ? ' off' : ''),
              'aria-current': props.sel === r.project_id ? 'true' : undefined,
              onClick: function () { props.onSel(r.project_id); } },
              h('div', { className: 'rm' },
                h('div', { className: 'rn', title: (r.mgmt_no ? r.mgmt_no + ' ' : '') + (r.name || '') },
                  r.mgmt_no ? h('span', { className: 'cu-no' }, r.mgmt_no) : null, r.name || '(이름 없음)', statusChip(r.status)),
                h('div', { className: 'rl' + (r.last_id ? '' : ' none') }, last)),
              h('div', { className: 'rs' },
                h('span', { className: 'rt' }, shortTime(r.last_at)),
                h('span', { className: 'rb' },
                  r.muted ? h('span', { className: 'cu-mute', title: '알림 꺼짐', 'aria-label': '알림 꺼짐' }, '🔕') : null,
                  b.m ? h('span', { className: 'cu-badge at', title: '나를 부른 글' }, '@' + (b.m > 9 ? '9+' : b.m)) : null,
                  b.u ? h('span', { className: 'cu-badge', title: '안 읽은 글' }, b.u > 99 ? '99+' : b.u) : null)));
          })));
  }

  // ── 방(대화) ──
  //   props: sb · user · project({id, name, mgmt_no, status, pm_id, pm_external_name}) · embedded(공정관리 상세 탭) ·
  //          onBack(휴대폰 목록으로) · onRead(id, at) · onMember(id) · onMute(id, muted)
  function Room(props) {
    var sb = props.sb, user = props.user || {}, project = props.project || {};
    var pid = project.id, me = user.id;
    var isAdmin = user.role === 'admin';
    var isMobile = !!(S && S.isMobile && S.isMobile());
    // 글쓰기 제한 분류(config CHAT.LIMITED_CATEGORIES) — 권한을 읽은 뒤 다시 그린다. 서버(chat_can_write)도 같은 판정
    var pw = useState(0), setPermTick = pw[1];
    useEffect(function () {
      var alive = true;
      if (S && S.loadPerms) Promise.resolve(S.loadPerms(sb)).then(function () { if (alive) setPermTick(function (n) { return n + 1; }); }, function () {});
      return function () { alive = false; };
    }, []);
    var canWrite = !(S && S.chatCanWrite) || S.chatCanWrite(project.category);

    var a1 = useState([]), msgs = a1[0], setMsgs = a1[1];
    var a2 = useState(true), loading = a2[0], setLoading = a2[1];
    var a3 = useState(''), err = a3[0], setErr = a3[1];
    var a4 = useState(false), hasOlder = a4[0], setHasOlder = a4[1];
    var a5 = useState(false), hasNewer = a5[0], setHasNewer = a5[1];      // 찾은 글 둘레를 보는 중(최신 아님)
    var a6 = useState([]), users = a6[0], setUsers = a6[1];
    var a7 = useState([]), members = a7[0], setMembers = a7[1];
    var a8 = useState(false), muted = a8[0], setMuted = a8[1];
    var a9 = useState(null), readLine = a9[0], setReadLine = a9[1];       // 열 때 읽은 시각(「여기까지 읽음」)
    var b1 = useState(''), text = b1[0], setText = b1[1];
    var b2 = useState(null), replyTo = b2[0], setReplyTo = b2[1];
    var b3 = useState(null), editing = b3[0], setEditing = b3[1];         // { id, body }
    var b4 = useState(false), sending = b4[0], setSending = b4[1];
    var b5 = useState(null), mpick = b5[0], setMpick = b5[1];             // { q, start, idx }
    var b6 = useState(false), searchOpen = b6[0], setSearchOpen = b6[1];
    var b7 = useState(''), searchQ = b7[0], setSearchQ = b7[1];
    var b8 = useState(null), searchRes = b8[0], setSearchRes = b8[1];
    var b9 = useState(false), showPeople = b9[0], setShowPeople = b9[1];
    var c1 = useState(false), deskOk = c1[0], setDeskOk = c1[1];
    var c2 = useState(null), attachSt = c2[0], setAttachSt = c2[1];      // { done, total, name } 첨부 진행
    var c3 = useState(null), dropAsk = c3[0], setDropAsk = c3[1];        // 앱이 넘긴 끌어다 놓기 { token, count, names }
    var c4 = useState(0), newBelow = c4[0], setNewBelow = c4[1];
    var c5 = useState(null), hl = c5[0], setHl = c5[1];
    var c6 = useState(null), menuFor = c6[0], setMenuFor = c6[1];        // ⋯ 메뉴 연 메시지 id
    var c7 = useState(null), delAsk = c7[0], setDelAsk = c7[1];
    var c8 = useState(false), attachMenu = c8[0], setAttachMenu = c8[1];

    var listRef = useRef(null), taRef = useRef(null);
    var msgsRef = useRef(msgs); msgsRef.current = msgs;
    var newerRef = useRef(false); newerRef.current = hasNewer;
    var atBottomRef = useRef(true);
    var markedRef = useRef('');
    var markTimer = useRef(null);
    var genRef = useRef(0);
    var aliveRef = useRef(true);
    var scrollModeRef = useRef(null);
    var pickedRef = useRef({});
    var olderBusy = useRef(false);
    var caretRef = useRef(null);   // 멘션을 고른 뒤 둘 글자 위치 — 그리기 직후(같은 작업 안)에 놓아 빠른 입력이 앞에 끼지 않게

    var userById = useMemo(function () { var o = {}; users.forEach(function (u) { o[u.id] = u; }); return o; }, [users]);
    function nameOf(id) { var u = userById[id]; return u ? u.name : ''; }
    var myName = nameOf(me) || user.name || '';
    var isMember = !!(me && (project.pm_id === me || members.some(function (m) { return m.user_id === me && m.role !== 'contractor'; })));

    useEffect(function () { aliveRef.current = true; return function () { aliveRef.current = false; }; }, []);
    useEffect(function () { loadUsers(sb).then(function (u) { if (aliveRef.current) setUsers(u); }); desk.features().then(function (ok) { if (aliveRef.current) setDeskOk(ok); }); }, []);

    function fetchLatest() {
      var n = PAGE();
      return sb.from('chat_messages').select('*').eq('project_id', pid).order('created_at', { ascending: false }).limit(n + 1)
        .then(function (r) {
          if (r.error) return { error: r.error };
          var d = (r.data || []).map(normRow), more = d.length > n;
          if (more) d = d.slice(0, n);
          return { rows: d.reverse(), more: more };
        });
    }
    function loadMembers() {
      return sb.from('project_members').select('user_id,role').eq('project_id', pid).then(function (r) {
        if (!r.error && aliveRef.current) setMembers(r.data || []);
        return r;
      });
    }

    // 방이 바뀌면 처음부터
    useEffect(function () {
      var gen = ++genRef.current;
      setMsgs([]); setLoading(true); setErr(''); setHasOlder(false); setHasNewer(false); setReplyTo(null); setEditing(null);
      setSearchOpen(false); setSearchQ(''); setSearchRes(null); setNewBelow(0); setReadLine(null); setHl(null); setDropAsk(null);
      setMenuFor(null); setDelAsk(null); setShowPeople(false); setAttachMenu(false); setMembers([]); setMuted(false);
      markedRef.current = ''; atBottomRef.current = true; pickedRef.current = {};
      if (!pid) return;
      Promise.all([
        fetchLatest(),
        sb.from('chat_reads').select('last_read_at').eq('project_id', pid).eq('user_id', me).maybeSingle(),
        sb.from('chat_mutes').select('project_id').eq('project_id', pid).eq('user_id', me).maybeSingle(),
        loadMembers(),
      ]).then(function (r) {
        if (gen !== genRef.current) return;
        var m = r[0];
        if (m.error) { setErr(errText(m.error, '대화를 불러오지 못했어요.')); setLoading(false); return; }
        setReadLine(r[1] && r[1].data ? fixTs(r[1].data.last_read_at) : '');
        setMuted(!!(r[2] && r[2].data));
        scrollModeRef.current = 'initial';
        setMsgs(m.rows); setHasOlder(m.more); setLoading(false);
      }, function (e) {
        if (gen !== genRef.current) return;
        setErr(errText(e, '대화를 불러오지 못했어요.')); setLoading(false);
      });
    }, [pid]);

    // 실시간
    useEffect(function () {
      if (!pid) return;
      return hub(sb).on(function (type, row) {
        if (type === 'RESYNC') { resync(); return; }
        if (!row || row.project_id !== pid) return;
        if (type === 'INSERT' && newerRef.current) { if (row.author_id !== me) setNewBelow(function (n) { return n + 1; }); return; }
        setMsgs(function (cur) { return upsertRow(cur, row); });
        if (type === 'INSERT') {
          if (row.kind === 'system' && /^(member|pm)/.test(row.sys_type || '')) loadMembers();
          if (!atBottomRef.current && row.author_id !== me && row.kind !== 'system') setNewBelow(function (n) { return n + 1; });
        }
      });
    }, [pid]);

    function resync() {
      if (!pid || newerRef.current) return;
      var gen = genRef.current;
      fetchLatest().then(function (r) {
        if (gen !== genRef.current || r.error) return;
        setMsgs(function (cur) {
          var first = r.rows[0];
          var keep = first ? cur.filter(function (x) { return tsNum(x.created_at) < tsNum(first.created_at); }) : [];
          return mergeRows(keep, r.rows);
        });
      });
      loadMembers();
    }

    // 지금 보는 방(데스크탑 트레이 알림에서 뺀다)
    useEffect(function () {
      if (!pid) return;
      function upd() { var hid = viewHidden(); global.__kbChatActiveRoom = hid ? null : pid; if (!hid) scheduleMark(); }
      upd();
      document.addEventListener('visibilitychange', upd);
      global.addEventListener('kb-tab', upd);
      return function () {
        document.removeEventListener('visibilitychange', upd);
        global.removeEventListener('kb-tab', upd);
        if (global.__kbChatActiveRoom === pid) global.__kbChatActiveRoom = null;
        clearTimeout(markTimer.current);
      };
    }, [pid]);

    // 데스크탑 앱: 끌어다 놓은 파일(앱이 경로를 가지고 있고 웹에는 이름·개수·표만 넘김)
    useEffect(function () {
      if (!deskOk || !pid) return;
      var fn = function (d) {
        if (!d || !d.token || !aliveRef.current) return false;
        setDropAsk({ token: String(d.token), count: d.count || (d.names ? d.names.length : 0), names: Array.isArray(d.names) ? d.names.slice(0, 5) : [] });
        return true;
      };
      global.__kbDeskDrop = fn;
      return function () { if (global.__kbDeskDrop === fn) global.__kbDeskDrop = null; };
    }, [deskOk, pid]);

    // 읽음 처리: 화면이 보이고 맨 아래를 보고 있을 때, 마지막 글 시각까지
    function scheduleMark() {
      clearTimeout(markTimer.current);
      markTimer.current = setTimeout(markRead, 600);
    }
    function markRead() {
      if (!pid || newerRef.current || viewHidden() || !atBottomRef.current) return;
      var arr = msgsRef.current, last = arr[arr.length - 1];
      var at = last ? last.created_at : null;
      if (!at || (markedRef.current && tsNum(markedRef.current) >= tsNum(at))) return;
      markedRef.current = at;
      var gen = genRef.current;
      sb.rpc('chat_mark_read', { p_project: pid, p_upto: at }).then(function (r) {
        if (r.error) { if (gen === genRef.current) markedRef.current = ''; return; }
        if (S && S.chatMarkSeen) S.chatMarkSeen(pid);
        if (props.onRead) props.onRead(pid, at);
      });
    }

    // 멘션을 고른 뒤 글자 위치 — 바뀐 글이 그려진 바로 그 작업 안에서 놓는다(타이머로 미루면 그사이 친 글자가 뒤섞인다)
    useLayoutEffect(function () {
      var pos = caretRef.current;
      if (pos == null) return;
      caretRef.current = null;
      var ta = taRef.current;
      if (!ta) return;
      ta.focus();
      try { ta.setSelectionRange(pos, pos); } catch (x) {}
      autoSize(ta);
    }, [text]);

    // 스크롤: 처음 = 「여기까지 읽음」 줄 또는 맨 아래, 새 글 = 맨 아래를 보고 있었으면 따라감
    useLayoutEffect(function () {
      var el = listRef.current;
      if (!el) return;
      var mode = scrollModeRef.current;
      scrollModeRef.current = null;
      if (mode === 'initial') {
        var line = el.querySelector('.cu-unread');
        if (line) el.scrollTop = Math.max(0, line.offsetTop - 48);
        else el.scrollTop = el.scrollHeight;
        atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      } else if (mode && mode.keep != null) {
        el.scrollTop = el.scrollHeight - mode.keep;
      } else if (mode && mode.id) {
        var t = el.querySelector('[data-mid="' + mode.id + '"]');
        if (t) el.scrollTop = Math.max(0, t.offsetTop - el.clientHeight / 3);
        atBottomRef.current = false;
      } else if (mode === 'bottom' || atBottomRef.current) {
        el.scrollTop = el.scrollHeight;
        atBottomRef.current = true;
      }
      scheduleMark();
    }, [msgs]);

    function onScroll() {
      var el = listRef.current;
      if (!el) return;
      var bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      atBottomRef.current = bottom;
      if (bottom) { if (newBelow) setNewBelow(0); scheduleMark(); }
      if (el.scrollTop < 60 && hasOlder && !olderBusy.current && !loading) loadOlder();
    }
    function loadOlder() {
      var first = msgsRef.current[0];
      if (!first || olderBusy.current) return;
      olderBusy.current = true;
      var n = PAGE(), gen = genRef.current, el = listRef.current;
      sb.from('chat_messages').select('*').eq('project_id', pid).lt('created_at', first.created_at)
        .order('created_at', { ascending: false }).limit(n + 1).then(function (r) {
          olderBusy.current = false;
          if (gen !== genRef.current) return;
          if (r.error) { toast(errText(r.error, '이전 대화를 불러오지 못했어요.'), true); return; }
          var d = (r.data || []).map(normRow), more = d.length > n;
          if (more) d = d.slice(0, n);
          scrollModeRef.current = { keep: el ? el.scrollHeight - el.scrollTop : 0 };
          setMsgs(function (cur) { return mergeRows(d.reverse(), cur); });
          setHasOlder(more);
        }, function () { olderBusy.current = false; });
    }
    function toBottom() {
      if (newerRef.current) { backToLatest(); return; }
      var el = listRef.current;
      if (el) el.scrollTop = el.scrollHeight;
      atBottomRef.current = true; setNewBelow(0); scheduleMark();
    }
    function backToLatest() {
      var gen = genRef.current;
      fetchLatest().then(function (r) {
        if (gen !== genRef.current || r.error) return;
        scrollModeRef.current = 'bottom';
        setHasNewer(false); newerRef.current = false; setNewBelow(0);
        setMsgs(r.rows); setHasOlder(r.more);
      });
    }
    function scrollToMsg(id) {
      var el = listRef.current, t = el && el.querySelector('[data-mid="' + id + '"]');
      if (!t) return false;
      el.scrollTop = Math.max(0, t.offsetTop - el.clientHeight / 3);
      setHl(id);
      setTimeout(function () { if (aliveRef.current) setHl(function (x) { return x === id ? null : x; }); }, 1800);
      return true;
    }
    // 찾은 글로: 이미 읽어 둔 곳이면 스크롤, 아니면 그 둘레만 읽는다
    function jumpTo(row) {
      if (scrollToMsg(row.id)) return;
      var gen = genRef.current;
      Promise.all([
        sb.from('chat_messages').select('*').eq('project_id', pid).lte('created_at', row.created_at).order('created_at', { ascending: false }).limit(30),
        sb.from('chat_messages').select('*').eq('project_id', pid).gt('created_at', row.created_at).order('created_at', { ascending: true }).limit(31),
      ]).then(function (r) {
        if (gen !== genRef.current) return;
        if (r[0].error || r[1].error) { toast(errText(r[0].error || r[1].error, '그 글을 불러오지 못했어요.'), true); return; }
        var before = (r[0].data || []).map(normRow).reverse(), after = (r[1].data || []).map(normRow);
        var newer = after.length > 30;
        if (newer) after = after.slice(0, 30);
        scrollModeRef.current = { id: row.id };
        setHasNewer(newer); newerRef.current = newer; setHasOlder(true);
        setMsgs(before.concat(after));
        setHl(row.id);
        setTimeout(function () { if (aliveRef.current) setHl(function (x) { return x === row.id ? null : x; }); }, 1800);
      });
    }

    // ── 찾기 ──
    function runSearch(ev) {
      if (ev) ev.preventDefault();
      var q = searchQ.trim();
      if (!q) { setSearchRes(null); return; }
      var pat = '%' + q.replace(/[\\%_]/g, function (c) { return '\\' + c; }) + '%';
      setSearchRes({ busy: true, rows: [] });
      sb.from('chat_messages').select('id,author_name,body,created_at,kind,sys_type').eq('project_id', pid).eq('deleted', false)
        .ilike('body', pat).order('created_at', { ascending: false }).limit(50).then(function (r) {
          if (r.error) { setSearchRes(null); toast(errText(r.error, '찾지 못했어요.'), true); return; }
          setSearchRes({ busy: false, rows: (r.data || []).map(normRow), q: q });
        });
    }

    // ── 쓰기 ──
    var cands = useMemo(function () {
      return users.filter(function (u) { return canChat(u) && u.id !== me; }).map(function (u) { return { id: u.id, name: u.name || '' }; })
        .filter(function (u) { return u.name; });
    }, [users, me]);
    function mentionsOf(body) { return findMentions(body, cands, pickedRef.current); }
    function insertMsg(row) {
      return sb.from('chat_messages').insert(row).select().single();
    }
    function afterSent(r) {
      if (r.data) { scrollModeRef.current = 'bottom'; atBottomRef.current = true; setMsgs(function (cur) { return upsertRow(cur, normRow(r.data)); }); }
      if (!isMember) { loadMembers(); if (props.onMember) props.onMember(pid); }
    }
    function send() {
      var body = text.replace(/\r\n?/g, '\n').trim();
      if (!body || sending || !pid || !canWrite) return;
      if (body.length > MAXLEN()) { toast('메시지는 ' + MAXLEN() + '자까지 쓸 수 있어요.', true); return; }
      if (newerRef.current) backToLatest();
      setSending(true);
      insertMsg({ project_id: pid, kind: 'text', body: body, reply_to: replyTo ? replyTo.id : null, mentions: mentionsOf(body) }).then(function (r) {
        setSending(false);
        if (r.error) { toast(errText(r.error, '보내지 못했어요.'), true); return; }
        setText(''); setReplyTo(null); setMpick(null); pickedRef.current = {};
        afterSent(r);
        if (taRef.current) { taRef.current.style.height = ''; taRef.current.focus(); }
      }, function (e) { setSending(false); toast(errText(e, '보내지 못했어요.'), true); });
    }

    // 멘션 자동 완성
    var mcands = useMemo(function () {
      if (!mpick) return [];
      var q = mpick.q || '';
      var inRoom = {};
      if (project.pm_id) inRoom[project.pm_id] = 1;
      members.forEach(function (m) { inRoom[m.user_id] = 1; });
      return cands.filter(function (u) { return !q || u.name.indexOf(q) >= 0; })
        .sort(function (a, b) { return (inRoom[b.id] ? 1 : 0) - (inRoom[a.id] ? 1 : 0) || a.name.localeCompare(b.name, 'ko'); })
        .slice(0, 8).map(function (u) { return { id: u.id, name: u.name, inRoom: !!inRoom[u.id] }; });
    }, [mpick, cands, members, project.pm_id]);
    function autoSize(ta) {
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight + 2, 150) + 'px';
    }
    function onText(e) {
      var v = e.target.value;
      setText(v);
      autoSize(e.target);
      var caret = e.target.selectionStart == null ? v.length : e.target.selectionStart;
      var m = /(^|[\s(（])@([^\s@]{0,20})$/.exec(v.slice(0, caret));
      if (m) setMpick({ q: m[2], start: caret - m[2].length - 1, idx: 0 });
      else if (mpick) setMpick(null);
    }
    function chooseMention(u) {
      var ta = taRef.current, v = text, st = mpick ? mpick.start : v.length;
      var caret = ta && ta.selectionStart != null ? ta.selectionStart : v.length;
      var nv = v.slice(0, st) + '@' + u.name + ' ' + v.slice(caret);
      pickedRef.current[u.id] = 1;
      caretRef.current = st + u.name.length + 2;
      setText(nv); setMpick(null);
    }
    function onKey(e) {
      var composing = e.nativeEvent && (e.nativeEvent.isComposing || e.keyCode === 229);
      if (mpick && mcands.length) {
        if (e.key === 'ArrowDown') { e.preventDefault(); setMpick({ q: mpick.q, start: mpick.start, idx: (mpick.idx + 1) % mcands.length }); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); setMpick({ q: mpick.q, start: mpick.start, idx: (mpick.idx + mcands.length - 1) % mcands.length }); return; }
        if ((e.key === 'Enter' || e.key === 'Tab') && !composing) { e.preventDefault(); chooseMention(mcands[mpick.idx] || mcands[0]); return; }
        if (e.key === 'Escape') { e.preventDefault(); setMpick(null); return; }
      }
      if (e.key === 'Escape' && replyTo) { setReplyTo(null); return; }
      // 한글 입력 중(조합) Enter 는 글자 확정 — 보내지 않는다. 휴대폰은 Enter = 줄바꿈(보내기 단추로)
      if (e.key === 'Enter' && !e.shiftKey && !composing && !isMobile) { e.preventDefault(); send(); }
    }

    // ── 수정·삭제 ──
    function saveEdit() {
      if (!editing) return;
      var body = editing.body.replace(/\r\n?/g, '\n').trim();
      if (!body) { toast('내용을 입력해 주세요.', true); return; }
      var id = editing.id;
      sb.rpc('chat_edit', { p_id: id, p_body: body }).then(function (r) {
        if (r.error) { toast(errText(r.error, '고치지 못했어요.'), true); return; }
        setEditing(null);
        if (r.data && r.data.id) setMsgs(function (cur) { return upsertRow(cur, normRow(r.data)); });
      });
    }
    function doDelete(id) {
      sb.rpc('chat_delete', { p_id: id }).then(function (r) {
        setDelAsk(null); setMenuFor(null);
        if (r.error) { toast(errText(r.error, '지우지 못했어요.'), true); return; }
        if (r.data && r.data.id) setMsgs(function (cur) { return upsertRow(cur, normRow(r.data)); });
      });
    }
    function toggleMute() {
      var nv = !muted;
      sb.rpc('chat_set_mute', { p_project: pid, p_mute: nv }).then(function (r) {
        if (r.error) { toast(errText(r.error, '바꾸지 못했어요.'), true); return; }
        setMuted(nv);
        toast(nv ? '이 방 알림을 껐어요(나를 부른 글은 알려 드려요).' : '이 방 알림을 다시 켰어요.');
        if (S && S.refreshChatUnread) S.refreshChatUnread(sb);
        if (props.onMute) props.onMute(pid, nv);
      });
    }

    // ── 파일 ──
    function attachBlocked() {
      if (!canWrite) return LIMIT_MSG();
      if (C().ATTACH === false) return '파일 첨부는 아직 쓸 수 없어요.';
      if (!desk.on()) return '파일 첨부는 사무실 PC의 ' + APPNAME() + '에서 할 수 있어요.';
      if (!deskOk) return APPNAME() + '를 최신 버전으로 업데이트하면 첨부할 수 있어요.';
      if (!project.mgmt_no) return '관리번호 부여 후 첨부할 수 있어요.';
      return '';
    }
    function onAttachBtn() {
      var why = attachBlocked();
      if (why) { toast(why, true); return; }
      setAttachMenu(function (v) { return !v; });
    }
    function doAttach(pick, dropToken) {
      var why = attachBlocked();
      if (why) { toast(why, true); return; }
      if (attachSt) return;   // 복사 중
      setAttachMenu(false);
      setAttachSt({ done: 0, total: 0, name: '' });
      global.__kbChatProgress = function (p) {
        if (aliveRef.current && p) setAttachSt({ done: p.done || 0, total: p.total || 0, name: p.name || '' });
      };
      var caption = text.replace(/\r\n?/g, '\n').trim();
      folderName(sb, pid).then(function (fn) {
        return desk.attach({ projectId: pid, mgmtNo: project.mgmt_no, folderName: fn, pick: pick || 'files', dropToken: dropToken || null });
      }, function (err) {
        if (S && S.logError) S.logError(err, '용역 폴더 이름');
        return { ok: false, code: 'name', message: '용역 폴더 이름을 불러오지 못했어요. 잠시 뒤 다시 해 주세요.' };
      }).then(function (res) {
        global.__kbChatProgress = null;
        if (!aliveRef.current) return;
        setAttachSt(null); setDropAsk(null);
        if (!res) { toast('첨부하지 못했어요. ' + APPNAME() + '를 다시 켜 보세요.', true); return; }
        if (!res.ok) { if (res.code !== 'cancel') toast(deskErr(res, '첨부하지 못했어요.'), true); return; }
        var items = Array.isArray(res.items) ? res.items : [];
        if (!items.length) return;
        if (caption.length > MAXLEN()) caption = caption.slice(0, MAXLEN());
        insertMsg({ project_id: pid, kind: 'file', body: caption, attachments: items, reply_to: replyTo ? replyTo.id : null, mentions: mentionsOf(caption) }).then(function (r) {
          if (r.error) {
            toast('NAS 에는 복사했지만 대화에 올리지 못했어요' + (res.folder ? ' — ' + res.folder : '') + ' (' + errText(r.error, '') + ')', true);
            return;
          }
          if (caption) setText('');
          setReplyTo(null); pickedRef.current = {};
          afterSent(r);
        });
      });
    }
    function openFile(a, mode) {
      if (!deskOk) { copyPath(a.path); return; }
      desk.open({ path: a.path, mode: mode }).then(function (res) {
        if (!res) { toast('열지 못했어요. ' + APPNAME() + '를 다시 켜 보세요.', true); return; }
        if (!res.ok) { if (res.code !== 'cancel') toast(deskErr(res, '열지 못했어요.'), true); return; }
        if (mode === 'fetch') toast('내 PC로 가져왔어요' + (res.dest ? ': ' + res.dest : '') + '.');
      });
    }
    function copyPath(p) {
      copyText(p).then(function (ok) { toast(ok ? '경로를 복사했어요. 사무실 PC 탐색기 주소창에 붙여 넣으세요.' : '복사하지 못했어요: ' + p, !ok); });
    }
    // 웹 브라우저에 파일을 끌어다 놓으면 — 첨부는 데스크탑 앱에서만
    function onDragOver(e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) e.preventDefault(); }
    function onDrop(e) {
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      e.preventDefault();
      var why = attachBlocked();
      if (why) { toast(why, true); return; }
      if (!desk.drop(e.dataTransfer.files)) toast('파일은 첨부 단추로 올려 주세요.', true);
    }

    // ── 그리기 ──
    var people = useMemo(function () {
      var out = [], seen = {};
      function add(id, role) {
        if (!id || seen[id]) return;
        seen[id] = 1;
        var u = userById[id];
        out.push({ id: id, name: u ? u.name : '(알 수 없음)', role: role, ok: canChat(u) });
      }
      if (project.pm_id) add(project.pm_id, 'pm');
      members.forEach(function (m) { if (m.role !== 'contractor') add(m.user_id, m.role); });
      return out;
    }, [members, userById, project.pm_id]);
    var pmText = project.pm_id ? nameOf(project.pm_id)
      : project.pm_external_name ? project.pm_external_name + ((global.APP_CONFIG && global.APP_CONFIG.PROJECT_PM && global.APP_CONFIG.PROJECT_PM.EXTERNAL_SUFFIX) || '(외부)') : '';

    // 「여기까지 읽음」: 열 때 읽은 시각 뒤 첫 남의 글(맨 처음 글이면 줄 없음)
    var unreadIdx = -1;
    if (readLine !== null && readLine !== '') {
      var rl = tsNum(readLine);
      for (var ui = 0; ui < msgs.length; ui++) {
        var mm = msgs[ui];
        if (mm.kind !== 'system' && mm.author_id !== me && tsNum(mm.created_at) > rl) { unreadIdx = ui; break; }
      }
      if (unreadIdx === 0 && !hasOlder) unreadIdx = -1;
    }
    var byId = {};
    msgs.forEach(function (m) { byId[m.id] = m; });

    function msgActions(m, mine) {
      var acts = [];
      if (!m.deleted && canWrite) acts.push(h('button', { key: 'r', type: 'button', className: 'cu-ib', onClick: function () { setReplyTo(m); setMenuFor(null); if (taRef.current) taRef.current.focus(); } }, '↩ 답장'));
      if (!m.deleted && m.kind === 'text') acts.push(h('button', { key: 'c', type: 'button', className: 'cu-ib', onClick: function () { copyText(m.body).then(function (ok) { toast(ok ? '글을 복사했어요.' : '복사하지 못했어요.', !ok); }); setMenuFor(null); } }, '복사'));
      if (mine && !m.deleted && m.kind === 'text') acts.push(h('button', { key: 'e', type: 'button', className: 'cu-ib', onClick: function () { setEditing({ id: m.id, body: m.body }); setMenuFor(null); } }, '수정'));
      if ((mine || isAdmin) && !m.deleted) {
        if (delAsk === m.id) {
          acts.push(h('span', { key: 'dq', className: 'cu-dq' }, '이 글을 지울까요?' + (m.kind === 'file' ? ' (NAS 파일은 그대로)' : '')));
          acts.push(h('button', { key: 'dy', type: 'button', className: 'cu-ib danger', onClick: function () { doDelete(m.id); } }, '삭제'));
          acts.push(h('button', { key: 'dn', type: 'button', className: 'cu-ib', onClick: function () { setDelAsk(null); } }, '취소'));
        } else {
          acts.push(h('button', { key: 'd', type: 'button', className: 'cu-ib', onClick: function () { setDelAsk(m.id); } }, '삭제'));
        }
      }
      return acts;
    }
    function fileCards(m) {
      var list = m.attachments || [];
      if (!list.length) return null;
      return h('div', { className: 'cu-files' }, list.map(function (a, i) {
        var meta = a.kind === 'folder' ? ('폴더' + (a.count != null ? ' · ' + a.count + '개' : '') + (a.size != null ? ' · ' + fmtSize(a.size) : ''))
                                       : fmtSize(a.size);
        var btns = deskOk
          ? [h('button', { key: 'o', type: 'button', className: 'cu-ib', title: '탐색기로 이 파일이 있는 폴더 열기', onClick: function () { openFile(a, 'reveal'); } }, '열기'),
             h('button', { key: 'f', type: 'button', className: 'cu-ib', title: '내 PC 받을 폴더로 복사', onClick: function () { openFile(a, 'fetch'); } }, '내 PC로')]
          : [h('button', { key: 'p', type: 'button', className: 'cu-ib', title: a.path, onClick: function () { copyPath(a.path); } }, '경로 복사')];
        return h('div', { key: i, className: 'cu-file' },
          h('span', { className: 'ic', 'aria-hidden': 'true' }, fileIcon(a)),
          h('div', { className: 'fm' },
            h('b', { title: a.orig && a.orig !== a.name ? '원래 이름: ' + a.orig : a.name }, a.name),
            h('small', { title: a.path }, (meta ? meta + ' · ' : '') + a.path)),
          h('div', { className: 'fb' }, btns));
      }));
    }
    function renderMsg(m, i) {
      var nodes = [];
      var prev = msgs[i - 1];
      var day = dDate(m.created_at);
      if (!prev || dDate(prev.created_at) !== day) nodes.push(h('div', { key: 'd' + m.id, className: 'cu-day' }, dateLabel(day)));
      if (i === unreadIdx) nodes.push(h('div', { key: 'u' + m.id, className: 'cu-unread' }, '여기부터 안 읽은 글'));
      if (m.kind === 'system') {
        nodes.push(h('div', { key: m.id, 'data-mid': m.id, className: 'cu-sys' + (hl === m.id ? ' hl' : '') },
          h('span', null, m.body, h('time', null, hm(m.created_at)))));
        return nodes;
      }
      var mine = m.author_id === me;
      var cmp = prev && prev.kind !== 'system' && prev.author_id === m.author_id && dDate(prev.created_at) === day
        && !m.reply_to && (tsNum(m.created_at) - tsNum(prev.created_at)) < 5 * 60 * 1e6 && i !== unreadIdx;
      var mNames = (m.mentions || []).map(nameOf).filter(Boolean).sort(function (a, b) { return b.length - a.length; });
      var meMentioned = (m.mentions || []).indexOf(me) >= 0;
      var who = m.author_name || nameOf(m.author_id) || '(알 수 없음)';
      var body;
      if (m.deleted) body = h('div', { className: 'cu-del' }, '삭제된 메시지입니다');
      else if (editing && editing.id === m.id) {
        body = h('div', { className: 'cu-edit' },
          h('textarea', { className: 'cu-ta', value: editing.body, autoFocus: true, maxLength: MAXLEN(), 'aria-label': '글 고치기',
            onChange: function (e) { setEditing({ id: m.id, body: e.target.value }); autoSize(e.target); },
            onKeyDown: function (e) {
              var comp = e.nativeEvent && (e.nativeEvent.isComposing || e.keyCode === 229);
              if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
              else if (e.key === 'Enter' && !e.shiftKey && !comp && !isMobile) { e.preventDefault(); saveEdit(); }
            } }),
          h('div', { className: 'cu-acts' },
            h('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: saveEdit }, '저장'),
            h('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: function () { setEditing(null); } }, '취소')));
      } else {
        body = h('div', null,
          m.body ? h('div', { className: 'cu-body' }, renderBody(m.body, mNames, meMentioned ? myName : null),
            m.edited_at ? h('span', { className: 'cu-edited' }, '(수정됨)') : null) : null,
          m.kind === 'file' ? fileCards(m) : null);
      }
      var q = m.reply_to ? byId[m.reply_to] : null;
      nodes.push(h('div', { key: m.id, 'data-mid': m.id,
        className: 'cu-msg' + (cmp ? ' cmp' : '') + (mine ? ' mine' : '') + (meMentioned ? ' at-me' : '') + (hl === m.id ? ' hl' : '') + (menuFor === m.id ? ' menu' : '') },
        h('div', { className: 'cu-av', style: { background: avColor(m.author_id) }, 'aria-hidden': 'true' }, (who || '?').charAt(0)),
        h('div', { className: 'cu-mb' },
          cmp ? null : h('div', { className: 'cu-mh' },
            h('span', { className: 'cu-name' }, who),
            h('time', { className: 'cu-time', title: dt(m.created_at) }, hm(m.created_at))),
          m.reply_to ? h('div', { className: 'cu-quote', role: 'button', tabIndex: 0, title: '원래 글로',
            onClick: function () { if (q) scrollToMsg(q.id); else toast('원래 글이 위쪽에 있어요(이전 대화 더 보기).'); },
            onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (q) scrollToMsg(q.id); } } },
            '↩ ' + (q ? (q.author_name || '') + ': ' + msgSnippet(q) : '이전 메시지')) : null,
          body,
          menuFor === m.id ? h('div', { className: 'cu-acts' }, msgActions(m, mine)) : null),
        (m.deleted || (editing && editing.id === m.id)) ? null
          : h('button', { type: 'button', className: 'cu-dots', 'aria-label': '글 메뉴', 'aria-expanded': menuFor === m.id ? 'true' : 'false',
              onClick: function () { setDelAsk(null); setMenuFor(menuFor === m.id ? null : m.id); } }, '⋯')));
      return nodes;
    }

    var blocked = attachBlocked();
    var header = h('div', { className: 'cu-head' },
      props.onBack ? h('button', { type: 'button', className: 'cu-ib cu-back', 'aria-label': '방 목록으로', onClick: props.onBack }, '←') : null,
      h('div', { className: 'cu-title' },
        props.embedded ? h('b', null, (S && S.chatLabel ? S.chatLabel() : '프로젝트 대화'))
          : h('b', { title: (project.mgmt_no || '') + ' ' + (project.name || '') },
              project.mgmt_no ? h('span', { className: 'cu-no' }, project.mgmt_no) : null, project.name || '', statusChip(project.status)),
        h('small', null, (pmText ? 'PM ' + pmText + ' · ' : '') + '참여 ' + people.length + '명' + (muted ? ' · 알림 꺼짐' : ''))),
      h('button', { type: 'button', className: 'cu-ib' + (searchOpen ? ' on' : ''), 'aria-label': '대화 찾기', title: '대화 찾기',
        onClick: function () { setSearchOpen(!searchOpen); setShowPeople(false); } }, '🔍'),
      h('button', { type: 'button', className: 'cu-ib' + (showPeople ? ' on' : ''), 'aria-label': '참여자', title: '참여자',
        onClick: function () { setShowPeople(!showPeople); setSearchOpen(false); } }, '👥 ' + people.length),
      props.embedded ? h('a', { className: 'cu-ib', href: 'chat.html#p=' + encodeURIComponent(pid), title: '대화 화면에서 크게 보기' }, '크게')
        : h('a', { className: 'cu-ib', href: 'project.html?project=' + encodeURIComponent(pid), title: '공정관리에서 이 용역 보기' }, '용역'));

    var panel = null;
    if (searchOpen) {
      panel = h('div', { className: 'cu-panel' },
        h('form', { className: 'cu-sform', onSubmit: runSearch },
          h('input', { className: 'cu-q', type: 'search', value: searchQ, autoFocus: true, placeholder: '이 방에서 찾기(글·시스템 소식)', 'aria-label': '이 방에서 찾기',
            onChange: function (e) { setSearchQ(e.target.value); } }),
          h('button', { type: 'submit', className: 'btn btn-primary btn-sm' }, '찾기')),
        searchRes ? (searchRes.busy ? h('div', { className: 'cu-sr-none' }, '찾는 중…')
          : !searchRes.rows.length ? h('div', { className: 'cu-sr-none' }, '「' + searchRes.q + '」 — 찾은 글이 없어요.')
          : h('div', { className: 'cu-sr' }, searchRes.rows.map(function (r) {
              return h('button', { key: r.id, type: 'button', className: 'cu-sr-i', onClick: function () { jumpTo(r); } },
                h('small', null, dt(r.created_at) + (r.kind === 'system' ? ' · 소식' : r.author_name ? ' · ' + r.author_name : '')),
                h('span', null, cut(r.body, 120)));
            }))) : null);
    } else if (showPeople) {
      panel = h('div', { className: 'cu-panel' },
        h('div', { className: 'cu-people' }, people.length ? people.map(function (p) {
          return h('span', { key: p.id, className: 'cu-person' + (p.ok ? '' : ' off') },
            p.name, h('small', null, roleText(p.role)), p.id === me ? h('small', null, '나') : null);
        }) : h('span', { className: 'cu-sr-none' }, '아직 참여자가 없어요.')),
        h('div', { className: 'cu-mute-row' },
          isMember ? h('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: toggleMute },
                       muted ? '🔔 이 방 알림 다시 켜기' : '🔕 방 나가기(알림만 끔)')
                   : h('span', { className: 'cu-hint' }, '참여자가 아니어서 나를 부른 글만 알려 드려요.' + (canWrite ? ' 글을 쓰면 참여자(' + ROLE_CHAT() + ')로 들어가요.' : ''))));
    }

    var composer = !canWrite ? h('div', { className: 'cu-comp cu-ro', role: 'note' }, LIMIT_MSG()) : h('div', { className: 'cu-comp' },
      mpick && mcands.length ? h('div', { className: 'cu-pop', role: 'listbox', 'aria-label': '부를 사람' }, mcands.map(function (u, i) {
        return h('button', { key: u.id, type: 'button', role: 'option', 'aria-selected': i === mpick.idx ? 'true' : 'false',
          className: i === mpick.idx ? 'on' : '', onMouseDown: function (e) { e.preventDefault(); chooseMention(u); } },
          '@' + u.name, u.inRoom ? h('small', null, '참여자') : null);
      })) : null,
      replyTo ? h('div', { className: 'cu-bar' },
        h('span', { className: 't' }, '↩ ' + (replyTo.author_name || '') + ': ' + msgSnippet(replyTo)),
        h('button', { type: 'button', className: 'cu-ib', 'aria-label': '답장 취소', onClick: function () { setReplyTo(null); } }, '✕')) : null,
      dropAsk ? h('div', { className: 'cu-bar ask' },
        h('span', { className: 't' }, (dropAsk.count || 0) + '개 항목을 이 방에 첨부할까요? (NAS 「' + (C().ATTACH_SUBDIR || '주고받은 파일') + '」 폴더로 복사)'
          + (dropAsk.names.length ? ' — ' + dropAsk.names.join(', ') : '')),
        h('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: function () { doAttach('drop', dropAsk.token); } }, '첨부'),
        h('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: function () { setDropAsk(null); } }, '취소')) : null,
      attachSt ? h('div', { className: 'cu-bar' },
        h('span', { className: 't' }, 'NAS 에 복사하는 중…' + (attachSt.total ? ' ' + attachSt.done + '/' + attachSt.total : '') + (attachSt.name ? ' · ' + attachSt.name : '')),
        attachSt.total ? h('span', { className: 'cu-prog', 'aria-hidden': 'true' }, h('i', { style: { width: Math.round(100 * attachSt.done / Math.max(1, attachSt.total)) + '%' } })) : null) : null,
      attachMenu ? h('div', { className: 'cu-amenu' },
        h('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: function () { doAttach('files'); } }, '📄 파일 고르기'),
        h('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: function () { doAttach('folder'); } }, '📁 폴더 고르기'),
        h('span', { className: 'cu-hint' }, 'NAS 용역 폴더 「' + (C().ATTACH_SUBDIR || '주고받은 파일') + '」에 복사하고 대화에는 경로만 남겨요. 입력칸 글은 설명으로 같이 올라가요.')) : null,
      h('div', { className: 'cu-crow' },
        C().ATTACH === false ? null : h('button', { type: 'button', className: 'cu-ib cu-clip' + (blocked ? ' dim' : ''), 'aria-label': '파일 첨부', title: blocked || '파일 첨부(NAS 에 복사)',
          onClick: onAttachBtn, disabled: !!attachSt }, '📎'),
        h('textarea', { ref: taRef, className: 'cu-ta', rows: 1, value: text, maxLength: MAXLEN(), disabled: !pid || loading,
          placeholder: isMobile ? '메시지 입력' : '메시지 입력 · @이름으로 부르기 · Enter 보내기, Shift+Enter 줄바꿈',   // 휴대폰은 칸이 좁아 짧게(두 줄로 잘림)
          'aria-label': '메시지 입력', onChange: onText, onKeyDown: onKey,
          onBlur: function () { setTimeout(function () { if (aliveRef.current) setMpick(null); }, 150); } }),
        h('button', { type: 'button', className: 'btn btn-primary cu-send', onClick: send, disabled: sending || !text.trim() }, sending ? '…' : '보내기')));

    return h('div', { className: 'cu-room' + (props.embedded ? ' emb' : ''), onDragOver: onDragOver, onDrop: onDrop },
      header,
      panel,
      h('div', { className: 'cu-list', ref: listRef, onScroll: onScroll, role: 'log', 'aria-live': 'polite', 'aria-label': '대화 내용' },
        err ? h('div', { className: 'cu-err' }, err)
        : loading ? h('div', { className: 'cu-wait' }, '불러오는 중…')
        : [
            hasOlder ? h('button', { key: 'older', type: 'button', className: 'btn btn-secondary btn-sm cu-more', onClick: loadOlder }, '이전 대화 더 보기') : null,
            !msgs.length ? h('div', { key: 'empty', className: 'cu-empty' }, '아직 대화가 없어요. 첫 글을 남겨 보세요.') : null,
          ].concat(msgs.map(renderMsg)).concat([
            hasNewer ? h('button', { key: 'newer', type: 'button', className: 'btn btn-secondary btn-sm cu-more', onClick: backToLatest }, '최신 대화로') : null,
          ])),
      newBelow ? h('button', { type: 'button', className: 'cu-new', onClick: toBottom }, '새 글 ' + newBelow + '개 ↓') : null,
      composer);
  }

  // ── 화면 CSS(한 번) ──
  var CSS = [
    '.cu-room{display:flex;flex-direction:column;height:100%;min-height:0;background:#fff;position:relative;}',
    '.cu-head{display:flex;align-items:center;gap:6px;padding:8px 12px;border-bottom:1px solid #e2e8f0;min-height:52px;flex-shrink:0;}',
    '.cu-title{flex:1;min-width:0;}',
    '.cu-title b{display:block;font-size:14px;font-weight:800;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.cu-title small{display:block;font-size:11px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}',
    '.cu-no{color:var(--theme,#0f172a);font-weight:800;margin-right:5px;}',
    '.cu-ib{border:1px solid #e2e8f0;background:#fff;border-radius:8px;height:32px;min-width:32px;padding:0 9px;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:12px;font-weight:700;color:#475569;cursor:pointer;font-family:inherit;text-decoration:none;white-space:nowrap;flex-shrink:0;}',
    '.cu-ib:hover{background:#f1f5f9;}',
    '.cu-ib.on{background:#eff6ff;border-color:#bfdbfe;color:#1d4ed8;}',
    '.cu-ib.danger{background:#fee2e2;border-color:#fecaca;color:#dc2626;}',
    '.cu-ib.dim{opacity:.55;}',
    '.cu-ib:disabled{opacity:.5;cursor:default;}',
    'html.sys-m .cu-ib{height:40px;min-width:40px;}',
    '.cu-panel{border-bottom:1px solid #e2e8f0;background:#f8fafc;padding:10px 12px;flex-shrink:0;max-height:45%;overflow-y:auto;}',
    '.cu-sform{display:flex;gap:6px;}',
    '.cu-sr{display:flex;flex-direction:column;gap:4px;margin-top:8px;}',
    '.cu-sr-i{display:flex;flex-direction:column;gap:2px;text-align:left;border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:6px 10px;cursor:pointer;font-family:inherit;}',
    '.cu-sr-i:hover{background:#eff6ff;}',
    '.cu-sr-i small{font-size:10.5px;color:#94a3b8;}',
    '.cu-sr-i span{font-size:12.5px;color:#1e293b;word-break:break-word;}',
    '.cu-sr-none{display:block;font-size:12px;color:#94a3b8;padding:8px 2px 2px;}',
    '.cu-people{display:flex;flex-wrap:wrap;gap:6px;}',
    '.cu-person{display:inline-flex;align-items:center;gap:4px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:3px 10px;font-size:12.5px;font-weight:700;color:#0f172a;}',
    '.cu-person small{font-size:10.5px;font-weight:600;color:#64748b;}',
    '.cu-person.off{color:#94a3b8;}',
    '.cu-mute-row{margin-top:10px;}',
    '.cu-hint{font-size:11.5px;color:#64748b;line-height:1.5;}',
    '.cu-list{flex:1;overflow-y:auto;min-height:0;padding:6px 0 14px;position:relative;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;}',
    '.cu-more{display:flex;margin:6px auto 10px;}',
    '.cu-day{display:flex;align-items:center;gap:10px;margin:14px 16px 6px;font-size:11px;color:#94a3b8;font-weight:600;}',
    '.cu-day:before,.cu-day:after{content:"";flex:1;height:1px;background:#e2e8f0;}',
    '.cu-unread{display:flex;align-items:center;gap:10px;margin:10px 16px;font-size:11px;color:#dc2626;font-weight:700;}',
    '.cu-unread:before,.cu-unread:after{content:"";flex:1;height:1px;background:#fecaca;}',
    '.cu-sys{text-align:center;margin:4px 16px;font-size:11.5px;color:#64748b;line-height:1.5;}',
    '.cu-sys span{display:inline-block;background:#f1f5f9;border-radius:10px;padding:2px 10px;max-width:100%;word-break:break-word;}',
    '.cu-sys time{color:#94a3b8;margin-left:6px;font-size:10.5px;}',
    '.cu-sys.hl span{background:#fef9c3;}',
    '.cu-msg{position:relative;display:flex;gap:10px;padding:6px 44px 2px 16px;}',
    '.cu-msg.cmp{padding-top:1px;}',
    '.cu-msg:hover{background:#f8fafc;}',
    '.cu-msg.at-me{background:#fffbeb;}',
    '.cu-msg.hl{background:#fef9c3;}',
    '.cu-av{width:32px;height:32px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px;}',
    '.cu-msg.cmp .cu-av{visibility:hidden;height:4px;}',
    '.cu-mb{flex:1;min-width:0;}',
    '.cu-mh{display:flex;align-items:baseline;gap:6px;}',
    '.cu-name{font-size:13px;font-weight:800;color:#0f172a;}',
    '.cu-msg.mine .cu-name{color:var(--theme2,#1b3a6b);}',
    '.cu-time{font-size:10.5px;color:#94a3b8;}',
    '.cu-body{font-size:13.5px;line-height:1.55;color:#1e293b;white-space:pre-wrap;word-break:break-word;}',
    '.cu-body a{color:#2563eb;text-decoration:underline;word-break:break-all;}',
    '.cu-at{color:#1d4ed8;font-weight:700;}',
    '.cu-at.me{background:#fef3c7;color:#92400e;border-radius:3px;padding:0 2px;}',
    '.cu-del{font-size:12.5px;color:#94a3b8;font-style:italic;}',
    '.cu-edited{font-size:10.5px;color:#94a3b8;margin-left:4px;}',
    '.cu-quote{font-size:12px;color:#475569;border-left:3px solid #cbd5e1;padding:2px 8px;margin:2px 0 4px;background:#f8fafc;border-radius:0 6px 6px 0;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.cu-dots{position:absolute;right:10px;top:4px;width:28px;height:24px;border:1px solid #e2e8f0;background:#fff;border-radius:6px;color:#64748b;cursor:pointer;opacity:0;font-size:14px;line-height:1;font-family:inherit;}',
    '.cu-msg:hover .cu-dots,.cu-dots:focus,.cu-msg.menu .cu-dots{opacity:1;}',
    'html.sys-m .cu-dots{opacity:.75;width:36px;height:32px;}',
    '.cu-acts{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 2px;}',
    '.cu-dq{font-size:12px;color:#b91c1c;font-weight:700;}',
    '.cu-edit .cu-ta{width:100%;}',
    '.cu-files{display:flex;flex-direction:column;gap:6px;margin:4px 0 2px;max-width:600px;}',
    '.cu-file{display:flex;align-items:center;gap:10px;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;background:#fff;}',
    '.cu-file .ic{font-size:22px;flex-shrink:0;}',
    '.cu-file .fm{flex:1;min-width:0;}',
    '.cu-file .fm b{display:block;font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.cu-file .fm small{display:block;font-size:11px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.cu-file .fb{display:flex;gap:4px;flex-shrink:0;}',
    'html.sys-m .cu-file{flex-wrap:wrap;}',
    'html.sys-m .cu-file .fb{width:100%;justify-content:flex-end;}',
    '.cu-new{position:absolute;left:50%;transform:translateX(-50%);bottom:86px;z-index:4;border:0;background:#1d4ed8;color:#fff;border-radius:16px;padding:6px 14px;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 4px 12px rgba(29,78,216,.3);font-family:inherit;}',
    '.cu-comp{border-top:1px solid #e2e8f0;padding:8px 12px calc(8px + env(safe-area-inset-bottom,0px));flex-shrink:0;background:#fff;position:relative;}',
    '.cu-room.emb .cu-comp{padding-bottom:8px;}',
    '.cu-comp.cu-ro{text-align:center;color:#64748b;font-size:13px;padding-top:13px;padding-bottom:calc(13px + env(safe-area-inset-bottom,0px));background:#f8fafc;}',
    '.cu-crow{display:flex;align-items:flex-end;gap:8px;}',
    '.cu-ta{flex:1;min-width:0;resize:none;border:1.5px solid #e2e8f0;border-radius:10px;padding:9px 12px;font-size:13.5px;line-height:1.45;font-family:inherit;max-height:150px;min-height:40px;background:#fff;color:#0f172a;}',
    '.cu-ta:focus{outline:none;border-color:#1d4ed8;}',
    '.cu-clip{height:40px;width:40px;font-size:16px;}',
    '.cu-send{height:40px;padding:0 16px;}',
    '.cu-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;color:#475569;background:#f1f5f9;border-radius:8px;padding:6px 10px;margin-bottom:6px;}',
    '.cu-bar.ask{background:#eff6ff;color:#1e3a8a;}',
    '.cu-bar .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.cu-prog{display:block;width:100%;height:4px;background:#e2e8f0;border-radius:2px;overflow:hidden;}',
    '.cu-prog i{display:block;height:100%;background:#2563eb;transition:width .2s;}',
    '.cu-amenu{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:6px;}',
    '.cu-pop{position:absolute;left:12px;right:12px;bottom:100%;margin-bottom:4px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 8px 24px rgba(15,23,42,.12);max-height:240px;overflow-y:auto;z-index:6;}',
    '.cu-pop button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border:0;background:#fff;font-size:13px;font-weight:700;text-align:left;cursor:pointer;font-family:inherit;color:#0f172a;}',
    '.cu-pop button.on,.cu-pop button:hover{background:#eff6ff;}',
    '.cu-pop small{color:#94a3b8;font-size:11px;font-weight:600;}',
    '.cu-wait,.cu-empty{padding:40px 16px;text-align:center;color:#94a3b8;font-size:13px;line-height:1.6;}',
    '.cu-err{margin:12px;padding:10px 12px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:8px;font-size:13px;}',
    '.cu-notice{display:flex;align-items:center;justify-content:center;padding:40px 16px;min-height:100%;}',
    '.cu-notice-box{max-width:420px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:22px;box-shadow:0 10px 30px rgba(15,23,42,.08);}',
    '.cu-notice-t{font-size:16px;font-weight:800;margin-bottom:10px;color:#0f172a;}',
    '.cu-notice-box p{font-size:14px;color:#334155;line-height:1.6;margin:0 0 16px;}',
    '.cu-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%) translateY(20px);background:#0f172a;color:#fff;padding:10px 16px;border-radius:10px;font-size:13px;line-height:1.5;opacity:0;pointer-events:none;transition:opacity .2s,transform .2s;z-index:1000;max-width:calc(100vw - 32px);}',
    '.cu-toast.on{opacity:1;transform:translateX(-50%) translateY(0);}',
    '.cu-toast.bad{background:#b91c1c;}',
    '.cu-rl{display:flex;flex-direction:column;height:100%;min-height:0;background:#fff;}',
    '.cu-rl-top{padding:10px 12px 8px;border-bottom:1px solid #e2e8f0;flex-shrink:0;}',
    '.cu-tabs{display:flex;gap:6px;margin-bottom:8px;}',
    '.cu-tab{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;border:1px solid #e2e8f0;background:#fff;border-radius:8px;font-size:13px;font-weight:700;color:#475569;cursor:pointer;font-family:inherit;}',
    '.cu-tab.on{background:var(--theme,#0f172a);border-color:var(--theme,#0f172a);color:#fff;}',
    'html.sys-m .cu-tab{height:40px;}',
    '.cu-q{width:100%;min-width:0;padding:8px 10px;border:1.5px solid #e2e8f0;border-radius:8px;font-size:13px;font-family:inherit;background:#fff;}',
    '.cu-q:focus{outline:none;border-color:#1d4ed8;}',
    '.cu-rooms{flex:1;overflow-y:auto;min-height:0;}',
    '.cu-r{display:flex;gap:8px;width:100%;padding:10px 12px;border:0;border-bottom:1px solid #f1f5f9;background:#fff;text-align:left;cursor:pointer;font-family:inherit;align-items:flex-start;}',
    '.cu-r:hover{background:#f8fafc;}',
    '.cu-r.on{background:#eff6ff;}',
    '.cu-r .rm{flex:1;min-width:0;}',
    '.cu-r .rn{font-size:13px;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '.cu-r.off .rn{color:#94a3b8;}',
    '.cu-r .rl{font-size:12px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;}',
    '.cu-r .rl.none{color:#cbd5e1;}',
    '.cu-r .rs{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0;}',
    '.cu-r .rt{font-size:10.5px;color:#94a3b8;min-height:14px;}',
    '.cu-r .rb{display:flex;gap:3px;align-items:center;}',
    '.cu-badge{display:inline-block;background:#ef4444;color:#fff;border-radius:10px;padding:0 6px;font-size:10.5px;font-weight:800;line-height:17px;min-width:17px;text-align:center;}',
    '.cu-tab.on .cu-badge{background:#fff;color:#ef4444;}',
    '.cu-badge.at{background:#f59e0b;}',
    '.cu-mute{font-size:11px;}',
    '.cu-st{font-size:10px;color:#64748b;background:#f1f5f9;border-radius:4px;padding:0 4px;margin-left:5px;font-weight:600;vertical-align:1px;}',
  ].join('\n');
  function injectCss() {
    if (document.getElementById('chat-ui-css')) return;
    var s = document.createElement('style');
    s.id = 'chat-ui-css';
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  injectCss();

  global.ChatUI = {
    Room: Room,
    RoomList: RoomList,
    viewHidden: viewHidden,
    NoticeGate: NoticeGate,
    hub: hub,
    toast: toast,
    loadUsers: loadUsers,
    canChat: canChat,
    desk: desk,
    tsNum: tsNum,
    normRow: normRow,
    fixTs: fixTs,
    cut: cut,
    shortTime: shortTime,
    findMentions: findMentions,
    roleText: roleText,
  };
})(window);
