/* 화면 시험용 가짜 Supabase (docs/chat/test/run.js 가 페이지에 넣는다 — 실제 사이트에는 쓰지 않음, _config.yml 이 docs/chat 을 빼고 내보낸다)
 *   window.__SEED = { me, users, projects, project_members, chat_messages, chat_reads, chat_mutes, chat_prefs, perms }
 *   supabase-js 에서 화면이 쓰는 만큼만 흉내 낸다: from().select/insert/update/delete + 거르기 · rpc · channel(실시간) · auth.
 *   대화 DB 함수(chat_room_list · chat_unread_counts · chat_mark_read …)와 저장 트리거(쓴 사람·시각·멘션 정리·참여인원 추가)는
 *   docs/chat/sql/02_apply.sql 과 같은 규칙으로 JS 로 다시 썼다.
 */
(function () {
  'use strict';
  var SEED = window.__SEED || {};
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  var DB = {};
  ['users', 'projects', 'project_members', 'chat_messages', 'chat_reads', 'chat_mutes', 'chat_prefs'].forEach(function (t) { DB[t] = clone(SEED[t] || []); });
  var ME = SEED.me;
  var LOG = window.__FAKE_LOG = [];
  window.__FAKE_DB = DB;
  var seq = 0;
  function uuid() { seq++; var s = ('000000000000' + seq.toString(16)).slice(-12); return 'f0000000-0000-4000-8000-' + s; }
  var lastTs = 0;
  // 서버 시각(마이크로초, '+00:00') — 늘 앞으로만
  function nowTs() {
    var us = Date.now() * 1000;
    if (us <= lastTs) us = lastTs + 1;
    lastTs = us;
    var ms = Math.floor(us / 1000), micro = us % 1000;
    var iso = new Date(ms).toISOString();   // ...sss Z
    return iso.slice(0, 23) + ('00' + micro).slice(-3) + '+00:00';
  }
  function meRow() { return DB.users.filter(function (u) { return u.id === ME; })[0] || null; }
  function isStaff(id) {
    var u = DB.users.filter(function (x) { return x.id === id; })[0];
    return !!(u && u.auth_id && u.role !== 'contractor' && !u.must_change_pw && !u.must_change_id && (!u.leave_date || u.leave_date >= '2026-12-12'));
  }

  // ── 거르기 ──
  function cmpv(a, b) { if (a == null && b == null) return 0; if (a == null) return -1; if (b == null) return 1; return a < b ? -1 : a > b ? 1 : 0; }
  function likeRe(pat) {
    var out = '', i = 0;
    while (i < pat.length) {
      var c = pat.charAt(i);
      if (c === '\\' && i + 1 < pat.length) { out += pat.charAt(i + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i += 2; continue; }
      if (c === '%') out += '[\\s\\S]*'; else if (c === '_') out += '[\\s\\S]'; else out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i++;
    }
    return new RegExp('^' + out + '$', 'i');
  }
  function Q(table) { this.t = table; this.f = []; this.ord = []; this.lim = null; this.mode = 'select'; this.one = null; this.payload = null; this.ret = false; }
  Q.prototype.select = function () { if (this.mode !== 'select') this.ret = true; return this; };
  Q.prototype.eq = function (c, v) { this.f.push(function (r) { return r[c] === v || (v != null && String(r[c]) === String(v)); }); return this; };
  Q.prototype.neq = function (c, v) { this.f.push(function (r) { return r[c] !== v; }); return this; };
  Q.prototype.lt = function (c, v) { this.f.push(function (r) { return cmpv(r[c], v) < 0; }); return this; };
  Q.prototype.lte = function (c, v) { this.f.push(function (r) { return cmpv(r[c], v) <= 0; }); return this; };
  Q.prototype.gt = function (c, v) { this.f.push(function (r) { return cmpv(r[c], v) > 0; }); return this; };
  Q.prototype.gte = function (c, v) { this.f.push(function (r) { return cmpv(r[c], v) >= 0; }); return this; };
  Q.prototype.in = function (c, arr) { this.f.push(function (r) { return (arr || []).indexOf(r[c]) >= 0; }); return this; };
  Q.prototype.is = function (c, v) { this.f.push(function (r) { return r[c] == v; }); return this; };
  Q.prototype.ilike = function (c, pat) { var re = likeRe(pat); this.f.push(function (r) { return re.test(String(r[c] || '')); }); return this; };
  Q.prototype.like = Q.prototype.ilike;
  Q.prototype.not = function () { return this; };
  Q.prototype.or = function () { return this; };
  Q.prototype.filter = function () { return this; };
  Q.prototype.contains = function () { return this; };
  Q.prototype.order = function (c, o) { this.ord.push({ c: c, asc: !(o && o.ascending === false) }); return this; };
  Q.prototype.limit = function (n) { this.lim = n; return this; };
  Q.prototype.range = function (a, b) { this.rng = [a, b]; return this; };
  Q.prototype.single = function () { this.one = 'single'; return this; };
  Q.prototype.maybeSingle = function () { this.one = 'maybe'; return this; };
  Q.prototype.abortSignal = function () { return this; };
  Q.prototype.insert = function (rows) { this.mode = 'insert'; this.payload = rows; return this; };
  Q.prototype.upsert = function (rows) { this.mode = 'insert'; this.payload = rows; return this; };
  Q.prototype.update = function (patch) { this.mode = 'update'; this.payload = patch; return this; };
  Q.prototype.delete = function () { this.mode = 'delete'; return this; };
  Q.prototype.run = function () {
    var t = this.t, rows = DB[t] || [], self = this;
    var match = rows.filter(function (r) { return self.f.every(function (fn) { return fn(r); }); });
    if (this.mode === 'insert') {
      var list = Array.isArray(this.payload) ? this.payload : [this.payload];
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var res = insertRow(t, clone(list[i]));
        if (res.error) return { data: null, error: res.error, status: 400 };
        out.push(res.row);
      }
      LOG.push({ op: 'insert', table: t, rows: clone(out) });
      return this.finish(out);
    }
    if (this.mode === 'update') {
      match.forEach(function (r) { for (var k in self.payload) r[k] = self.payload[k]; });
      LOG.push({ op: 'update', table: t, patch: clone(this.payload), n: match.length });
      return this.finish(this.ret ? match : null);
    }
    if (this.mode === 'delete') {
      DB[t] = rows.filter(function (r) { return match.indexOf(r) < 0; });
      LOG.push({ op: 'delete', table: t, n: match.length });
      return this.finish(this.ret ? match : null);
    }
    LOG.push({ op: 'select', table: t });
    var data = match.slice();
    if (this.ord.length) data.sort(function (a, b) {
      for (var j = 0; j < self.ord.length; j++) { var o = self.ord[j], d = cmpv(a[o.c], b[o.c]); if (d) return o.asc ? d : -d; }
      return 0;
    });
    if (this.rng) data = data.slice(this.rng[0], this.rng[1] + 1);
    if (this.lim != null) data = data.slice(0, this.lim);
    return this.finish(data);
  };
  Q.prototype.finish = function (data) {
    data = clone(data);
    if (this.one) {
      var arr = Array.isArray(data) ? data : (data == null ? [] : [data]);
      if (this.one === 'single' && arr.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, status: 406 };
      return { data: arr[0] || null, error: null, status: 200 };
    }
    return { data: data, error: null, status: 200 };
  };
  Q.prototype.then = function (a, b) {
    var self = this;
    return new Promise(function (res) { setTimeout(function () { res(self.run()); }, 5); }).then(a, b);
  };

  // ── 저장 트리거(chat_messages) ──
  function rtRow(r) {   // Realtime 이 주는 모양(시각 끝 '+00')
    var o = clone(r);
    ['created_at', 'edited_at', 'deleted_at'].forEach(function (k) { if (o[k]) o[k] = o[k].replace('+00:00', '+00'); });
    return o;
  }
  var channels = [];
  function emit(table, type, row) {
    channels.slice().forEach(function (ch) {
      ch.handlers.forEach(function (hd) {
        var f = hd.filter || {};
        if (f.table === table && (f.event === '*' || f.event === type)) { try { hd.cb({ eventType: type, new: rtRow(row), old: {} }); } catch (e) { console.error(e); } }
      });
    });
  }
  window.__fakeEmit = emit;
  function isMember(pid, uid) {
    var p = DB.projects.filter(function (x) { return x.id === pid; })[0];
    if (p && p.pm_id === uid) return 'pm';
    var m = DB.project_members.filter(function (x) { return x.project_id === pid && x.user_id === uid && x.role !== 'contractor'; })[0];
    return m ? m.role : null;
  }
  function sysLine(pid, type, body) {
    var row = { id: uuid(), project_id: pid, author_id: null, author_name: null, kind: 'system', body: body, reply_to: null, mentions: [],
      attachments: [], sys_type: type, sys_data: {}, edited_at: null, deleted: false, deleted_at: null, deleted_by: null, created_at: nowTs() };
    DB.chat_messages.push(row);
    setTimeout(function () { emit('chat_messages', 'INSERT', row); }, 20);
    return row;
  }
  function insertRow(t, r) {
    if (t !== 'chat_messages') { if (!r.id) r.id = uuid(); (DB[t] = DB[t] || []).push(r); return { row: r }; }
    var me = meRow();
    if (!isStaff(ME)) return { error: { code: '42501', message: '프로젝트 대화는 직원만 쓸 수 있습니다.' } };
    if (r.kind !== 'text' && r.kind !== 'file') return { error: { code: '42501', message: '시스템 소식은 직접 쓸 수 없습니다.' } };
    var body = String(r.body || '').replace(/\r\n?/g, '\n').trim();
    if (body.length > 4000) return { error: { code: '22023', message: '메시지는 4000자까지 쓸 수 있습니다.' } };
    if (r.kind === 'text' && !body) return { error: { code: '22023', message: '내용을 입력해 주세요.' } };
    var att = r.kind === 'file' ? (r.attachments || []) : [];
    if (r.kind === 'file' && !att.length) return { error: { code: '22023', message: '첨부할 파일이 없습니다.' } };
    if (r.reply_to && !DB.chat_messages.some(function (c) { return c.id === r.reply_to && c.project_id === r.project_id; }))
      return { error: { code: '22023', message: '답장할 메시지를 찾을 수 없습니다.' } };
    var ments = [];
    (r.mentions || []).forEach(function (id) { if (id !== ME && isStaff(id) && ments.indexOf(id) < 0) ments.push(id); });
    if (!isMember(r.project_id, ME)) {   // chat_join
      DB.project_members.push({ id: uuid(), project_id: r.project_id, user_id: ME, role: 'chat' });
      sysLine(r.project_id, 'member_chat', '대화 참여: ' + me.name);
    }
    var row = { id: uuid(), project_id: r.project_id, author_id: ME, author_name: me.name, kind: r.kind, body: body, reply_to: r.reply_to || null,
      mentions: ments.sort(), attachments: att, sys_type: null, sys_data: null, edited_at: null, deleted: false, deleted_at: null, deleted_by: null, created_at: nowTs() };
    DB.chat_messages.push(row);
    setTimeout(function () { emit('chat_messages', 'INSERT', row); }, 30);
    return { row: row };
  }
  // 시험 스크립트가 「다른 사람이 쓴 글」을 넣을 때
  window.__fakeServerInsert = function (o) {
    var u = DB.users.filter(function (x) { return x.id === o.author; })[0] || {};
    var row = { id: uuid(), project_id: o.project_id, author_id: o.author, author_name: u.name, kind: o.kind || 'text', body: o.body || '', reply_to: null,
      mentions: o.mentions || [], attachments: o.attachments || [], sys_type: o.sys_type || null, sys_data: null, edited_at: null, deleted: false,
      deleted_at: null, deleted_by: null, created_at: nowTs() };
    if (row.kind === 'system') { row.author_id = null; row.author_name = null; }
    DB.chat_messages.push(row);
    emit('chat_messages', 'INSERT', row);
    return row.id;
  };

  // ── DB 함수 ──
  function snippet(c) {
    if (c.deleted) return '삭제된 메시지';
    if (c.kind === 'file') return ('📎 ' + ((c.attachments || []).map(function (a) { return a.name; }).join(', ') || '파일') + (c.body ? ' — ' + c.body : '')).slice(0, 80);
    return String(c.body || '').slice(0, 80);
  }
  function roomList() {
    if (!isStaff(ME)) return [];
    return DB.projects.map(function (p) {
      var role = isMember(p.id, ME);
      var rd = (DB.chat_reads.filter(function (r) { return r.project_id === p.id && r.user_id === ME; })[0] || {}).last_read_at || null;
      var muted = DB.chat_mutes.some(function (x) { return x.project_id === p.id && x.user_id === ME; });
      var msgs = DB.chat_messages.filter(function (c) { return c.project_id === p.id; });
      var tf = msgs.filter(function (c) { return c.kind === 'text' || c.kind === 'file'; }).sort(function (a, b) { return cmpv(a.created_at, b.created_at); });
      var lm = tf[tf.length - 1] || null;
      var unread = role && !muted ? Math.min(100, tf.filter(function (c) { return !c.deleted && c.author_id !== ME && (!rd || c.created_at > rd); }).length) : 0;
      var mentions = msgs.filter(function (c) { return (c.mentions || []).indexOf(ME) >= 0 && !c.deleted && (!rd || c.created_at > rd); }).length;
      return { project_id: p.id, name: p.name, mgmt_no: p.mgmt_no || null, status: p.status, category: p.category, pm_id: p.pm_id || null,
        pm_external_name: p.pm_external_name || null, end_date: p.end_date || null, my_role: role, is_member: !!role, muted: muted, last_read_at: rd,
        last_id: lm ? lm.id : null, last_at: lm ? lm.created_at : null, last_kind: lm ? lm.kind : null, last_author: lm ? lm.author_name : null,
        last_body: lm ? snippet(lm) : null, unread: unread, mentions: mentions };
    });
  }
  var RPC = {
    get_my_profile: function () { return meRow() ? [meRow()] : []; },
    my_perms: function () { return SEED.perms || {}; },
    my_pending_approvals: function () { return { team: 0, final: 0, cancel: 0, total: 0, letter: 0, letter_mine: 0 }; },
    chat_room_list: function () { return roomList(); },
    chat_unread_counts: function () {
      var r = roomList().filter(function (x) { return x.unread > 0 || x.mentions > 0; });
      r.sort(function (a, b) { return -cmpv(a.last_at, b.last_at); });
      var total = 0, mentions = 0;
      r.forEach(function (x) { total += (x.is_member && !x.muted) ? x.unread : x.mentions; mentions += x.mentions; });
      return { total: total, mentions: mentions, rooms: r.map(function (x) {
        return { p: x.project_id, u: x.unread, m: x.mentions, n: x.name, no: x.mgmt_no, a: x.last_author, b: x.last_body, at: x.last_at, mb: x.is_member && !x.muted };
      }) };
    },
    chat_mark_read: function (a) {
      var at = a.p_upto || nowTs();
      var ex = DB.chat_reads.filter(function (r) { return r.project_id === a.p_project && r.user_id === ME; })[0];
      if (ex) { if (at > ex.last_read_at) ex.last_read_at = at; } else DB.chat_reads.push({ project_id: a.p_project, user_id: ME, last_read_at: at });
      return at;
    },
    chat_set_mute: function (a) {
      DB.chat_mutes = DB.chat_mutes.filter(function (x) { return !(x.project_id === a.p_project && x.user_id === ME); });
      if (a.p_mute) DB.chat_mutes.push({ project_id: a.p_project, user_id: ME });
      return !!a.p_mute;
    },
    chat_notice_ack: function () {
      var ex = DB.chat_prefs.filter(function (x) { return x.user_id === ME; })[0];
      if (!ex) DB.chat_prefs.push({ user_id: ME, notice_ack_at: nowTs() });
      return nowTs();
    },
    chat_edit: function (a) {
      var m = DB.chat_messages.filter(function (c) { return c.id === a.p_id; })[0];
      if (!m) throw { code: 'P0002', message: '메시지를 찾을 수 없습니다.' };
      if (m.author_id !== ME) throw { code: '42501', message: '본인 글만 고칠 수 있습니다.' };
      m.body = String(a.p_body).trim(); m.edited_at = nowTs();
      setTimeout(function () { emit('chat_messages', 'UPDATE', m); }, 20);
      return clone(m);
    },
    chat_delete: function (a) {
      var m = DB.chat_messages.filter(function (c) { return c.id === a.p_id; })[0];
      if (!m) throw { code: 'P0002', message: '메시지를 찾을 수 없습니다.' };
      var admin = (meRow() || {}).role === 'admin';
      if (m.author_id !== ME && !admin) throw { code: '42501', message: '본인 글만 지울 수 있습니다.' };
      m.deleted = true; m.body = ''; m.attachments = []; m.mentions = []; m.deleted_at = nowTs(); m.deleted_by = ME;
      setTimeout(function () { emit('chat_messages', 'UPDATE', m); }, 20);
      return clone(m);
    },
    project_folder_names: function (a) { return a.p_rows.map(function (r) { return { k: r.k, folder: [r.no, r.short, r.name].filter(Boolean).join('_') }; }); },   // 모양만 — 글자 정리는 DB 시험(docs/project-folder/db)
    chat_note_photo: function () { return true; },
  };
  function R(name, args) { this.name = name; this.args = args || {}; this.one = null; }
  R.prototype.select = function () { return this; };
  R.prototype.single = function () { this.one = 'single'; return this; };
  R.prototype.maybeSingle = function () { this.one = 'maybe'; return this; };
  R.prototype.then = function (a, b) {
    var self = this;
    return new Promise(function (res) {
      setTimeout(function () {
        LOG.push({ op: 'rpc', name: self.name, args: clone(self.args) });
        var fn = RPC[self.name];
        if (!fn) { res({ data: null, error: null, status: 200 }); return; }
        try {
          var d = fn(self.args);
          if (self.one) d = Array.isArray(d) ? (d[0] || null) : d;
          res({ data: clone(d), error: null, status: 200 });
        } catch (e) { res({ data: null, error: e, status: 400 }); }
      }, 5);
    }).then(a, b);
  };

  function client() {
    return {
      from: function (t) { return new Q(t); },
      rpc: function (n, a) { return new R(n, a); },
      channel: function (name) {
        var ch = { name: name, handlers: [], st: null,
          on: function (type, filter, cb) { this.handlers.push({ filter: filter, cb: cb }); return this; },
          subscribe: function (cb) { var self = this; self.st = cb; channels.push(self); setTimeout(function () { if (cb) cb('SUBSCRIBED'); }, 10); return self; },
          unsubscribe: function () { return Promise.resolve('ok'); } };
        return ch;
      },
      removeChannel: function (ch) { channels = channels.filter(function (x) { return x !== ch; }); if (ch && ch.st) { try { ch.st('CLOSED'); } catch (e) {} } return Promise.resolve('ok'); },
      realtime: { setAuth: function () {} },
      auth: {
        getSession: function () { var u = meRow(); return Promise.resolve({ data: { session: u ? { access_token: 'tok', user: { id: u.auth_id } } : null }, error: null }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
        signOut: function () { return Promise.resolve({ error: null }); },
        refreshSession: function () { return Promise.resolve({ data: {}, error: null }); },
        signInWithPassword: function () { return Promise.resolve({ data: null, error: { message: 'no' } }); },
      },
      functions: { invoke: function () { return Promise.resolve({ data: null, error: null }); } },
      storage: { from: function () { return { list: function () { return Promise.resolve({ data: [], error: null }); },
        createSignedUrl: function () { return Promise.resolve({ data: null, error: null }); },
        download: function () { return Promise.resolve({ data: null, error: null }); } }; } },
    };
  }
  window.supabase = { createClient: function () { return client(); } };
})();
