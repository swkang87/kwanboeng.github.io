/**
 * home-data.js — 홈 대시보드 데이터 (2026-12-10, 1차)
 *
 * 전역 HomeData = docs/home-data-contract.md 규격 그대로(규격의 원본은 그 문서). 화면(home-dashboard/)은 이 객체만 쓴다.
 *   모든 함수는 Promise. 실패하면 Error(사용자에게 보여 줄 한국어 메시지)로 reject. getWeather 만 실패를 error 칸으로 돌려준다.
 * 전역 HomeDataHost = 홈 화면을 붙이는 쪽(home.html)만 쓰는 것 — 규격 밖이므로 home-dashboard/ 에서 쓰지 말 것.
 *   useClient(sb)       : 화면이 이미 만든 Supabase 클라이언트를 같이 쓴다(로그인 클라이언트를 두 개 만들지 않게)
 *   buildHomeConfig(c)  : config.js(APP_CONFIG) → HOME_CONFIG { companyName, logoUrl, primaryColor, weatherLabel, mobileMaxWidth }
 *                         (이 파일을 불러오면 window.HOME_CONFIG 가 비어 있을 때 한 번 채운다)
 *
 * 서버 쪽 판정(실제 차단)은 DB RLS·함수가 한다 — 여기 canEdit·canManage·isAdminTeam 은 화면 표시용 값을 서버에서 받아 옮길 뿐.
 *   직원 = is_internal_staff(), 관리 = 권한 키 home_manage(기본 admin + 관리팀, 시스템 → 권한 탭에서 바꿈).
 * 필요한 것: config.js, supabase-js(UMD), sysbar.js(로그인 세션 Sysbar.Auth). 이 파일은 Babel 없이 그대로 돈다(ES2017, ?. 안 씀).
 */
(function (global) {
  'use strict';

  var CFG = global.APP_CONFIG || {};
  var VERSION = '1.1.0';   // 1.1.0(2026-12-12) = getChatUnread · subscribe 'chat' 추가
  var CARD_IDS = ['greeting', 'weather', 'today', 'calendar', 'notice', 'poll'];
  var WIDTHS = ['half', 'full'];
  var HEIGHTS = ['compact', 'normal', 'tall'];
  var DEFAULT_CARDS = [
    { id: 'greeting', order: 0, width: 'full', height: 'compact', hidden: false },
    { id: 'weather',  order: 1, width: 'half', height: 'normal',  hidden: false },
    { id: 'today',    order: 2, width: 'half', height: 'normal',  hidden: false },
    { id: 'calendar', order: 3, width: 'full', height: 'tall',    hidden: false },
    { id: 'notice',   order: 4, width: 'half', height: 'normal',  hidden: false },
    { id: 'poll',     order: 5, width: 'half', height: 'normal',  hidden: false },
  ];
  var DEFAULT_GREETING = { title: '안녕하세요', subtitle: '오늘도 좋은 하루 보내세요' };
  var TEXT_MAX = 100;

  // ── Supabase 클라이언트(처음 쓸 때 만든다) ──────────────────────
  var _sb = null;
  function sb() {
    if (_sb) return _sb;
    if (!global.supabase || !global.supabase.createClient) throw new Error('서버 연결 준비가 되지 않았습니다. 새로고침해 주세요.');
    _sb = global.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
    return _sb;
  }
  function useClient(c) { if (c && c.from && c.rpc) _sb = c; }

  // 로그인 세션(sysbar 프로필 — users 행). 없으면 로그인 필요.
  function me() {
    var s = null;
    try { s = global.Sysbar && global.Sysbar.Auth ? global.Sysbar.Auth.getSession() : null; } catch (e) { s = null; }
    return s && s.id ? s : null;
  }
  function needLogin() {
    if (!me()) return Promise.reject(new Error('로그인이 필요합니다.'));
    return null;
  }

  // ── 오류 → 한국어 Error ─────────────────────────────────────
  function toError(err, fallback) {
    if (err instanceof Error && err._home) return err;
    var msg = (err && (err.message || err.error_description || err.error)) || '';
    var code = (err && err.code) ? String(err.code) : '';
    var text;
    if (/[가-힣]/.test(msg)) text = msg;                        // DB 함수·트리거가 낸 한국어 문구
    else if (code === '42501') text = '권한이 없습니다.';
    else if (code === '23505') text = '이미 있는 값입니다.';
    else if (code === '23514' || code === '22P02' || code === '22007' || code === '22008') text = '입력값이 올바르지 않습니다.';
    else if (code === '23503') text = '대상을 찾지 못했습니다.';
    else if (code === 'PGRST301' || code === '401' || /JWT|token/i.test(msg)) text = '로그인이 만료되었습니다. 다시 로그인해 주세요.';
    else if (!code && /fetch|network|Failed|abort/i.test(msg)) text = '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    else text = fallback || '처리하지 못했습니다.';
    var e = new Error(text);
    e._home = true; e.code = code; e.cause = err;
    return e;
  }
  function fail(msg) { var e = new Error(msg); e._home = true; return Promise.reject(e); }
  // supabase 응답 { data, error } → data 또는 reject
  function unwrap(fallback) {
    return function (r) { if (r && r.error) throw toError(r.error, fallback); return r ? r.data : null; };
  }
  function guard(fallback) { return function (e) { throw toError(e, fallback); }; }

  function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max || TEXT_MAX); }
  function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')); }
  function isoK(t) { // timestamptz 글자 그대로(서버가 +09:00 로 줌) 또는 null
    return t == null ? null : String(t);
  }
  function addDays(ymd, n) {
    var d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function todayK() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }

  // ── 설정(home_prefs) ───────────────────────────────────────
  function normalizePrefs(p) {
    p = p || {};
    var g = p.greeting || {};
    var out = {
      theme: p.theme === 'dark' ? 'dark' : 'light',
      greeting: {
        title: g.title == null ? DEFAULT_GREETING.title : str(g.title),
        subtitle: g.subtitle == null ? DEFAULT_GREETING.subtitle : str(g.subtitle),
      },
      cards: [],
    };
    var seen = {}, list = [];
    (Array.isArray(p.cards) ? p.cards : []).forEach(function (c, i) {
      if (!c || CARD_IDS.indexOf(c.id) < 0 || seen[c.id]) return;
      seen[c.id] = true;
      var def = DEFAULT_CARDS[CARD_IDS.indexOf(c.id)];
      list.push({
        id: c.id,
        order: typeof c.order === 'number' && isFinite(c.order) ? c.order : 1000 + i,
        width: WIDTHS.indexOf(c.width) >= 0 ? c.width : def.width,
        height: HEIGHTS.indexOf(c.height) >= 0 ? c.height : def.height,
        hidden: c.hidden === true,
      });
    });
    DEFAULT_CARDS.forEach(function (d) {            // 빠진 카드는 기본값으로 뒤에
      if (!seen[d.id]) list.push({ id: d.id, order: 2000 + d.order, width: d.width, height: d.height, hidden: d.hidden });
    });
    list.sort(function (a, b) { return a.order - b.order; });
    list.forEach(function (c, i) { c.order = i; });
    out.cards = list;
    return out;
  }

  function getPrefs() {
    return needLogin() || sb().from('home_prefs').select('theme,greeting,cards').maybeSingle()
      .then(unwrap('홈 설정을 불러오지 못했습니다.'))
      .then(function (row) { return normalizePrefs(row); }, guard('홈 설정을 불러오지 못했습니다.'));
  }
  function savePrefs(prefs) {
    var u = me();
    if (!u) return fail('로그인이 필요합니다.');
    var p = normalizePrefs(prefs);
    return sb().from('home_prefs').upsert({ user_id: u.id, theme: p.theme, greeting: p.greeting, cards: p.cards }, { onConflict: 'user_id' })
      .then(unwrap('홈 설정을 저장하지 못했습니다.'))
      .then(function () { return p; }, guard('홈 설정을 저장하지 못했습니다.'));
  }

  // ── 나 ─────────────────────────────────────────────────────
  function getMe() {
    return needLogin() || sb().rpc('home_me')
      .then(unwrap('내 정보를 불러오지 못했습니다.'))
      .then(function (d) {
        return { id: d.id, name: d.name || '', team: d.team || '', isAdminTeam: d.isAdminTeam === true };
      }, guard('내 정보를 불러오지 못했습니다.'));
  }

  // ── 날씨 ───────────────────────────────────────────────────
  function weatherLabel() { return (CFG.WEATHER && CFG.WEATHER.label) || ''; }
  function weatherError(msg) {
    return { label: weatherLabel(), updatedAt: null, current: null, hourly: [], error: msg };
  }
  function getWeather() {
    if (!me()) return Promise.resolve(weatherError('로그인이 필요합니다.'));
    var w = CFG.WEATHER || {};
    if (!w.nx || !w.ny) return Promise.resolve(weatherError('날씨 위치가 설정되지 않았습니다.'));
    var c;
    try { c = sb(); } catch (e) { return Promise.resolve(weatherError(e.message)); }
    // JWT 검증 Edge Function 은 토큰을 직접 붙인다(자동 첨부에 기대지 않음 — CLAUDE.md 패턴)
    return c.auth.getSession().then(function (r) {
      var tok = r && r.data && r.data.session ? r.data.session.access_token : null;
      if (!tok) return weatherError('로그인이 만료되었습니다. 다시 로그인해 주세요.');
      return c.functions.invoke('weather', {
        body: { nx: w.nx, ny: w.ny, label: w.label || '' },
        headers: { Authorization: 'Bearer ' + tok },
      }).then(function (res) {
        if (res.error) {
          var ctx = res.error.context;
          if (ctx && typeof ctx.json === 'function') {
            return ctx.json().then(function (b) { return weatherError((b && b.error) || '날씨를 불러오지 못했습니다.'); },
                                   function () { return weatherError('날씨를 불러오지 못했습니다.'); });
          }
          return weatherError('날씨 서버에 연결하지 못했습니다.');
        }
        var d = res.data || {};
        return {
          label: d.label || weatherLabel(),
          updatedAt: d.updatedAt || null,
          current: d.current || null,
          hourly: Array.isArray(d.hourly) ? d.hourly : [],
          error: d.error || null,
        };
      });
    }).catch(function () { return weatherError('날씨 서버에 연결하지 못했습니다.'); });
  }

  // ── 오늘(출장·연차) ────────────────────────────────────────
  function mapStaff(s) {
    return {
      id: s.id, name: s.name || '', team: s.team || '',
      status: s.status, destination: s.destination || null, returnAt: isoK(s.returnAt),
      leaveType: s.leaveType || null, updatedByName: s.updatedByName || null, updatedAt: isoK(s.updatedAt),
      canEdit: s.canEdit === true,
    };
  }
  function getToday() {
    return needLogin() || sb().rpc('home_today')
      .then(unwrap('오늘 현황을 불러오지 못했습니다.'))
      .then(function (d) {
        return { date: d.date, staff: (d.staff || []).map(mapStaff) };
      }, guard('오늘 현황을 불러오지 못했습니다.'));
  }
  function staffOne(userId) {
    return sb().rpc('home_today', { p_user: userId })
      .then(unwrap('오늘 현황을 불러오지 못했습니다.'))
      .then(function (d) {
        var s = (d && d.staff) || [];
        if (!s.length) throw toError({ message: '오늘 현황에 없는 직원입니다.' });
        return mapStaff(s[0]);
      });
  }
  // returnAt: null · Date · ISO 글자 · 'YYYY-MM-DDTHH:mm'(한국시간) · 'HH:mm'(오늘 한국시간)
  function normReturnAt(v) {
    if (v == null || v === '') return { ok: true, v: null };
    if (v instanceof Date) return isNaN(v.getTime()) ? { ok: false } : { ok: true, v: v.toISOString() };
    var s = String(v).trim();
    if (/^\d{1,2}:\d{2}$/.test(s)) s = todayK() + 'T' + (s.length === 4 ? '0' + s : s);
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(s)) s = s.replace(' ', 'T') + (s.length <= 16 ? ':00' : '') + '+09:00';
    var t = Date.parse(s);
    return isNaN(t) ? { ok: false } : { ok: true, v: new Date(t).toISOString() };
  }
  function writeStatus(userId, row, fallback) {
    if (!me()) return fail('로그인이 필요합니다.');
    if (!userId) return fail('직원을 골라 주세요.');
    row.user_id = userId;
    return sb().from('staff_status').upsert(row, { onConflict: 'user_id' })
      .then(unwrap(fallback))
      .then(function () { return staffOne(userId); })
      .catch(guard(fallback));
  }
  function setTrip(userId, info) {
    info = info || {};
    var r = normReturnAt(info.returnAt);
    if (!r.ok) return fail('돌아오는 시각 형식이 올바르지 않습니다.');
    var dest = str(info.destination);
    return writeStatus(userId, { status: 'trip', destination: dest || null, return_at: r.v }, '출장을 저장하지 못했습니다.');
  }
  function clearTrip(userId) {
    return writeStatus(userId, { status: 'office', destination: null, return_at: null }, '출장을 해제하지 못했습니다.');
  }

  // ── 일정(회사 일정 company_events — 기존 홈 달력과 같은 표) ─────────
  //   여러 날 일정은 범위 안 날마다 한 줄(id = '일정id:날짜'), 하루 일정은 id = '일정id'. 회사 일정은 시간이 없어 allDay true.
  function getEvents(fromDate, toDate) {
    if (!isYmd(fromDate) || !isYmd(toDate) || fromDate > toDate) return fail('날짜 범위가 올바르지 않습니다.');
    if ((Date.parse(toDate) - Date.parse(fromDate)) / 86400e3 > 400) return fail('일정은 400일 안쪽 범위로 불러와 주세요.');
    return needLogin() || sb().from('company_events').select('id,title,date,end_date')
      .lte('date', toDate).gte('date', addDays(fromDate, -62)).order('date')
      .then(unwrap('일정을 불러오지 못했습니다.'))
      .then(function (rows) {
        var out = [];
        (rows || []).forEach(function (e) {
          var s = e.date, end = e.end_date && e.end_date > e.date ? e.end_date : e.date;
          if (end < fromDate) return;
          var multi = end !== s, d = s < fromDate ? fromDate : s, n = 0;
          while (d <= end && d <= toDate && n < 62) {
            out.push({ id: String(e.id) + (multi ? ':' + d : ''), title: e.title || '', date: d, startTime: null, endTime: null, allDay: true });
            d = addDays(d, 1); n++;
          }
        });
        out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.title < b.title ? -1 : 1); });
        return out;
      }, guard('일정을 불러오지 못했습니다.'));
  }

  // ── 공지(notices — 고정 공지 먼저, 최신순) ──────────────────────
  function getNotices(limit) {
    var n = Math.max(1, Math.min(50, parseInt(limit, 10) || 5));
    return needLogin() || sb().from('notices').select('id,title,created_at,created_by')
      .order('is_pinned', { ascending: false }).order('created_at', { ascending: false }).limit(n)
      .then(unwrap('공지를 불러오지 못했습니다.'))
      .then(function (rows) {
        rows = rows || [];
        var ids = rows.map(function (r) { return r.created_by; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
        var names = ids.length
          ? sb().from('users').select('id,name').in('id', ids).then(function (r) { return r.data || []; }, function () { return []; })
          : Promise.resolve([]);
        return names.then(function (us) {
          var m = {}; us.forEach(function (u) { m[u.id] = u.name; });
          return rows.map(function (r) {
            return { id: r.id, title: r.title || '', createdAt: r.created_at || null, authorName: m[r.created_by] || null };
          });
        });
      }, guard('공지를 불러오지 못했습니다.'));
  }

  // ── 투표 ───────────────────────────────────────────────────
  function mapPoll(p) {
    return {
      id: p.id, title: p.title || '', date: p.date || null, closed: p.closed === true,
      createdByName: p.createdByName || null, canManage: p.canManage === true,
      totalVotes: Number(p.totalVotes) || 0, myOptionId: p.myOptionId || null,
      options: (p.options || []).map(function (o) { return { id: o.id, title: o.title || '', votes: Number(o.votes) || 0 }; }),
    };
  }
  function listPolls() {
    return needLogin() || sb().rpc('home_polls')
      .then(unwrap('투표를 불러오지 못했습니다.'))
      .then(function (d) { return (d || []).map(mapPoll); }, guard('투표를 불러오지 못했습니다.'));
  }
  function getPoll(id) {
    return sb().rpc('home_polls', { p_id: id })
      .then(unwrap('투표를 불러오지 못했습니다.'))
      .then(function (d) {
        if (!d || !d.length) throw toError({ message: '투표를 찾지 못했습니다(지워졌을 수 있습니다).' });
        return mapPoll(d[0]);
      });
  }
  function createPoll(input) {
    input = input || {};
    var title = str(input.title);
    if (!title) return fail('투표 제목을 넣어 주세요.');
    if (input.date != null && input.date !== '' && !isYmd(input.date)) return fail('투표 날짜가 올바르지 않습니다.');
    var opts = (Array.isArray(input.options) ? input.options : []).map(function (o) { return str(o, 60); }).filter(Boolean);
    if (opts.length < 2) return fail('후보를 2개 이상 넣어 주세요.');
    return needLogin() || sb().rpc('home_poll_create', { p_title: title, p_date: input.date || null, p_options: opts })
      .then(unwrap('투표를 만들지 못했습니다.'))
      .then(getPoll)
      .catch(guard('투표를 만들지 못했습니다.'));
  }
  function vote(pollId, optionId) {
    var u = me();
    if (!u) return fail('로그인이 필요합니다.');
    if (!pollId || !optionId) return fail('후보를 골라 주세요.');
    return sb().from('poll_votes').upsert({ poll_id: pollId, user_id: u.id, option_id: optionId }, { onConflict: 'poll_id,user_id' })
      .then(unwrap('투표하지 못했습니다.'))
      .then(function () { return getPoll(pollId); })
      .catch(guard('투표하지 못했습니다.'));
  }
  function unvote(pollId) {
    var u = me();
    if (!u) return fail('로그인이 필요합니다.');
    return sb().from('poll_votes').delete().eq('poll_id', pollId).eq('user_id', u.id)
      .then(unwrap('투표를 취소하지 못했습니다.'))
      .then(function () { return getPoll(pollId); })
      .catch(guard('투표를 취소하지 못했습니다.'));
  }
  function addOption(pollId, title) {
    var u = me();
    if (!u) return fail('로그인이 필요합니다.');
    var t = str(title, 60);
    if (!t) return fail('후보 이름을 넣어 주세요.');
    return sb().from('poll_options').insert({ poll_id: pollId, title: t, created_by: u.id })
      .then(function (r) {
        if (r.error && String(r.error.code) === '23505') throw toError({ message: '같은 후보가 이미 있습니다.' });
        return unwrap('후보를 넣지 못했습니다.')(r);
      })
      .then(function () { return getPoll(pollId); })
      .catch(guard('후보를 넣지 못했습니다.'));
  }
  // RLS 로 걸러져 0줄이면 권한 없음
  function needRows(msg) {
    return function (rows) { if (!rows || !rows.length) throw toError({ message: msg }); return rows; };
  }
  function removeOption(pollId, optionId) {
    return needLogin() || sb().from('poll_options').delete().eq('id', optionId).eq('poll_id', pollId).select('id')
      .then(unwrap('후보를 지우지 못했습니다.'))
      .then(needRows('후보를 지울 수 없습니다(투표를 만든 사람이나 관리 담당만 지울 수 있습니다).'))
      .then(function () { return getPoll(pollId); })
      .catch(guard('후보를 지우지 못했습니다.'));
  }
  function closePoll(pollId) {
    return needLogin() || sb().from('polls').update({ closed: true }).eq('id', pollId).select('id')
      .then(unwrap('투표를 마감하지 못했습니다.'))
      .then(needRows('투표를 마감할 수 없습니다(투표를 만든 사람이나 관리 담당만 마감할 수 있습니다).'))
      .then(function () { return getPoll(pollId); })
      .catch(guard('투표를 마감하지 못했습니다.'));
  }
  function deletePoll(pollId) {
    return needLogin() || sb().from('polls').delete().eq('id', pollId).select('id')
      .then(unwrap('투표를 지우지 못했습니다.'))
      .then(needRows('투표를 지울 수 없습니다(투표를 만든 사람이나 관리 담당만 지울 수 있습니다).'))
      .then(function () { return true; })
      .catch(guard('투표를 지우지 못했습니다.'));
  }

  // ── 실시간 알림 ────────────────────────────────────────────
  //   Realtime: staff_status → 'today', polls·poll_options·poll_votes → 'poll'(남의 표는 polls.updated_at 이 올라 알 수 있음).
  //   공지·회사 일정·연차 표는 Realtime 에 넣지 않았다 → 날짜가 바뀔 때 'today'·'event', 화면을 5분 넘게 가렸다가 다시 볼 때 다섯 가지 모두,
  //   날씨는 30분마다 'weather'.
  var _seq = 0;
  function subscribe(callback) {
    if (typeof callback !== 'function') return function () {};
    var alive = true, timers = {}, channel = null, c = null;
    function emit(type) {
      if (!alive) return;
      clearTimeout(timers[type]);
      timers[type] = setTimeout(function () { if (alive) { try { callback({ type: type }); } catch (e) { if (global.console) console.error(e); } } }, 250);
    }
    try { c = sb(); } catch (e) { c = null; }
    if (c && me()) {
      c.auth.getSession().then(function (r) {
        if (!alive) return;
        var tok = r && r.data && r.data.session ? r.data.session.access_token : null;
        try { if (tok && c.realtime && c.realtime.setAuth) c.realtime.setAuth(tok); } catch (e) { /* 다음 토큰 갱신 때 */ }
        channel = c.channel('home-data-' + (++_seq) + '-' + Date.now())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_status' }, function () { emit('today'); })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'polls' }, function () { emit('poll'); })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_options' }, function () { emit('poll'); })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes' }, function () { emit('poll'); });
        // 프로젝트 대화(2026-12-12): 새 글이면 sysbar 숫자를 다시 읽는다 → 'sys-chat' → 아래에서 'chat'
        var S = global.Sysbar;
        if (S && S.chatAccess && S.chatAccess(me())) {
          channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, function (p) {
            if (p && p.new && p.new.kind !== 'system') { clearTimeout(timers._chatLoad); timers._chatLoad = setTimeout(function () { if (alive) S.refreshChatUnread(c); }, 1500); }
          });
        }
        channel.subscribe();
      }, function () { /* 실시간 없이도 아래 타이머는 돈다 */ });
    }
    var day = todayK();
    var dayTimer = setInterval(function () {
      var d = todayK();
      if (d !== day) { day = d; emit('today'); emit('event'); emit('poll'); }
    }, 60e3);
    var weatherTimer = setInterval(function () { emit('weather'); }, 30 * 60e3);
    var hiddenAt = 0;
    function onVis() {
      if (global.document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt >= 5 * 60e3) { ['today', 'poll', 'notice', 'event', 'weather'].forEach(emit); }
      hiddenAt = 0;
    }
    if (global.document) global.document.addEventListener('visibilitychange', onVis);
    function onChat() { emit('chat'); }
    global.addEventListener('sys-chat', onChat);
    return function unsubscribe() {
      if (!alive) return;
      alive = false;
      clearInterval(dayTimer); clearInterval(weatherTimer);
      Object.keys(timers).forEach(function (k) { clearTimeout(timers[k]); });
      if (global.document) global.document.removeEventListener('visibilitychange', onVis);
      global.removeEventListener('sys-chat', onChat);
      if (channel && c) { try { c.removeChannel(channel); } catch (e) { /* 이미 닫힘 */ } }
    };
  }

  // ── 프로젝트 대화 안 읽은 수(2026-12-12 추가) — 「안 읽은 대화」 카드용. 규격 docs/home-data-contract.md getChatUnread ──
  //   sysbar 의 같은 캐시(chat_unread_counts, 1분)를 쓴다 — 왼쪽 메뉴 숫자와 같은 값. 대화를 쓸 수 없는 사람(공개 전 · 협력업체)은 enabled:false(오류 아님)
  function getChatUnread() {
    var nl = needLogin(); if (nl) return nl;
    var S = global.Sysbar, u = me();
    var off = { enabled: false, total: 0, mentions: 0, rooms: [] };
    if (!S || !S.chatAccess || !S.loadChatUnread || !S.chatAccess(u)) return Promise.resolve(off);
    return S.loadChatUnread(sb()).then(function (d) {
      if (!d) throw toError(null, '안 읽은 대화를 불러오지 못했습니다.');
      return {
        enabled: true, total: Number(d.total) || 0, mentions: Number(d.mentions) || 0,
        rooms: (d.rooms || []).map(function (r) {
          return { projectId: r.p, name: r.n || '', mgmtNo: r.no || '', unread: Number(r.u) || 0, mentions: Number(r.m) || 0,
                   member: !!r.mb, lastAuthor: r.a || '', lastText: r.b || '', lastAt: isoK(r.at), url: 'chat.html#p=' + r.p };
        }),
      };
    }, guard('안 읽은 대화를 불러오지 못했습니다.'));
  }

  // ── HOME_CONFIG ────────────────────────────────────────────
  function buildHomeConfig(c) {
    c = c || CFG;
    return {
      companyName: c.COMPANY_SHORT || c.COMPANY_KO || '',
      logoUrl: c.LOGO_URL || '',
      primaryColor: c.COLOR_PRIMARY || '',
      weatherLabel: (c.WEATHER && c.WEATHER.label) || '',
      mobileMaxWidth: c.MOBILE_MAX_WIDTH || 768,
    };
  }
  if (!global.HOME_CONFIG) global.HOME_CONFIG = buildHomeConfig(CFG);

  // 동기 예외(서버 연결 준비 안 됨 등)도 늘 Promise reject 로
  function wrap(fn) {
    return function () {
      try { return Promise.resolve(fn.apply(null, arguments)); }
      catch (e) { return Promise.reject(toError(e)); }
    };
  }
  global.HomeData = Object.freeze({
    getMe: wrap(getMe), getPrefs: wrap(getPrefs), savePrefs: wrap(savePrefs), getWeather: wrap(getWeather),
    getToday: wrap(getToday), setTrip: wrap(setTrip), clearTrip: wrap(clearTrip),
    getEvents: wrap(getEvents), getNotices: wrap(getNotices),
    listPolls: wrap(listPolls), createPoll: wrap(createPoll), vote: wrap(vote), unvote: wrap(unvote),
    addOption: wrap(addOption), removeOption: wrap(removeOption), closePoll: wrap(closePoll), deletePoll: wrap(deletePoll),
    getChatUnread: wrap(getChatUnread),
    subscribe: subscribe,
  });
  global.HomeDataHost = Object.freeze({ VERSION: VERSION, useClient: useClient, buildHomeConfig: buildHomeConfig, normalizePrefs: normalizePrefs });
})(typeof window !== 'undefined' ? window : this);
