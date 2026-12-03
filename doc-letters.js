/* doc-letters.js — 서류(착수계 · 나중에 준공계·선금신청서·청구서 …) ↔ 공문 대장 연동 (전역 DocLetters, 2026-11-30)
 *
 * 공문이 들어가는 서류의 공통 흐름. 회사 값 없음(문서번호 모양은 DB 와 doc-defs.js 가 정한다).
 *   1) 경유처마다 번호 받는 방식: 'auto'(만들 때 DB issue_letter_numbers 로 받음, 기본) / 'manual'(직접 입력 — 새 번호 안 받음)
 *   2) 직접 입력 번호는 classify() 로 나눈다: 대장에 있음(연결) / 다른 공문·서류가 씀(경고, 연결 안 함) / 대장에 없음(새 줄 만들기 물음) / 아직 안 받은 번호(멈춤)
 *   3) 번호 받기 → 서류 만들기 → 발급 이력(doc_issue_logs) 저장 → link() 로 대장 줄에 이력 연결
 *   4) 만들기에 실패하면 받은 번호를 그대로 두고 다시 시도(같은 번호) 하거나 cancel() 로 취소
 *   5) 공문 대장에서 줄을 「삭제」(권한 letter_delete, DB official_letter_delete)하면 발급 이력은 그대로 두고 지운 번호는 official_letter_deletions 에 남는다
 *      → removed() 로 이력별 지운 번호를 읽어 「번호 삭제됨」 표시, 다시 내려받기 때 그 경유는 새 번호(자동 발급)·직접 입력으로(예전 번호를 다시 쓰지 않음)
 *
 * 새 서류를 붙이는 법: doc-defs.js 그 서류 정의에
 *     letter: { docType: '<서류 키>', label: '<대장 표시>', titleOf: function (title, via) { return …; } }
 *   를 넣고, DB doc_letter_perm() 에 그 서류 키 → 권한 키 한 줄을 더한다(security-fix\184 참고). 화면은 이 모듈 함수만 부른다.
 */
(function (root) {
  'use strict';

  function err(r) { if (r && r.error) throw r.error; return r ? r.data : null; }
  function cfg(def) {
    if (!def || !def.letter || !def.letter.docType) throw new Error('이 서류에는 공문 연동 설정(letter)이 없어요.');
    return def.letter;
  }
  // 'YYYY-MM-DD' → 연도(없으면 올해)
  function yearOf(iso) { var m = /^(\d{4})-/.exec(String(iso || '')); return m ? Number(m[1]) : new Date().getFullYear(); }
  // 직접 입력한 번호 → 대장 번호(정수). '246' · '246호' · '관보26-246' · '관보26-246호' 모두 246. 숫자가 없으면 null
  function parseNo(text) {
    var s = String(text || '').replace(/\s+/g, '').replace(/호$/, '');
    var m = /-(\d+)$/.exec(s) || /^(\d+)$/.exec(s);
    var n = m ? parseInt(m[1], 10) : NaN;
    return n > 0 ? n : null;
  }
  // 경유처 이름 → 제목 기본값(서류 정의의 titleOf)
  function titleOf(def, title, via) { return cfg(def).titleOf(String(title || '').trim(), String(via || '').trim()); }

  // 자동 발급: rows = [{title, recipient, via, issued_date, project_id}] → 대장 줄 배열(번호 순)
  function issue(sb, def, year, rows) {
    var c = cfg(def);
    var pay = rows.map(function (r) {
      return { kind: 'doc', doc_type: c.docType, title: r.title, recipient: r.recipient || '', via: r.via || '',
        issued_date: r.issued_date || '', project_id: r.project_id || '' };
    });
    return sb.rpc('issue_letter_numbers', { p_year: year, p_rows: pay }).then(function (r) {
      var d = err(r) || [];
      return d.slice().sort(function (a, b) { return a.seq - b.seq; });
    });
  }
  // 직접 입력 번호 확인 → {max, rows:[{id, seq, doc_no, kind, title, recipient, via, status, doc_type, doc_log_id, imported}]}
  function lookup(sb, def, year, seqs) {
    return sb.rpc('doc_letter_lookup', { p_doc: cfg(def).docType, p_year: year, p_seqs: seqs }).then(err);
  }
  // 대장에 없는 번호(이미 받은 범위 안)로 대장 줄 만들기
  function register(sb, def, year, seq, row) {
    return sb.rpc('doc_letter_register', { p_doc: cfg(def).docType, p_year: year, p_seq: seq,
      p_row: { title: row.title, recipient: row.recipient || '', via: row.via || '', issued_date: row.issued_date || '', project_id: row.project_id || '' } })
      .then(function (r) { var d = err(r); return Array.isArray(d) ? d[0] : d; });
  }
  // 발급 이력 ↔ 대장 줄 연결(내가 만든 이력, 연결 안 된 줄만)
  function link(sb, def, logId, ids) {
    if (!ids.length) return Promise.resolve(0);
    return sb.rpc('doc_letters_link', { p_doc: cfg(def).docType, p_log: logId, p_ids: ids }).then(err);
  }
  // 만들기 실패 → 방금 받은 번호 취소(연결 전 · 내가 받은 서류 공문만)
  function cancel(sb, def, ids, reason) {
    if (!ids.length) return Promise.resolve(0);
    return sb.rpc('doc_letters_cancel', { p_doc: cfg(def).docType, p_ids: ids, p_reason: reason }).then(err);
  }

  // 발급 이력별 대장에서 지운 번호 → { 이력 id: [{letter_id, year, seq, doc_no, doc_log_id, deleted_at, deleted_by_name}] }
  //  되살린 줄(같은 id 가 대장에 다시 있음)은 지운 것으로 보지 않는다. 읽기 실패 = 빈 결과(화면은 예전처럼)
  function removed(sb, def, logIds) {
    var ids = (logIds || []).filter(function (x, i, a) { return x != null && a.indexOf(x) === i; });
    if (!ids.length) return Promise.resolve({});
    return sb.from('official_letter_deletions').select('letter_id,year,seq,doc_no,doc_log_id,deleted_at,deleted_by_name').in('doc_log_id', ids).order('deleted_at')
      .then(function (r) {
        var rows = err(r) || [];
        if (!rows.length) return {};
        var byYear = {};
        rows.forEach(function (d) { if (d.seq != null) { var a = byYear[d.year] = byYear[d.year] || []; if (a.indexOf(d.seq) < 0) a.push(d.seq); } });
        return Promise.all(Object.keys(byYear).map(function (y) {
          return lookup(sb, def, Number(y), byYear[y].slice(0, 20)).then(function (look) { return look.rows || []; }, function () { return []; });
        })).then(function (lists) {
          var alive = {}; lists.forEach(function (l) { l.forEach(function (x) { alive[x.id] = 1; }); });
          var out = {};
          rows.forEach(function (d) { if (!alive[d.letter_id]) (out[d.doc_log_id] = out[d.doc_log_id] || []).push(d); });
          return out;
        });
      }).catch(function () { return {}; });
  }
  // 이력(과 그 원래 이력)에서 지운 번호 목록 — rm = removed() 결과
  function goneFor(rm, log) {
    var root = log && log.detail && log.detail.reissue_of;
    return ((rm && rm[log && log.id]) || []).concat(root && rm ? rm[root] || [] : []);
  }
  // 다시 내려받기 안내 문구(착수계·준공계 공용)
  function goneText(nos) {
    return '공문 대장에서 삭제된 번호: ' + nos.join(', ') + ' — 그 경유는 「자동 발급」(새 번호)으로 바꿔 두었어요. 이미 받아 둔 번호가 있으면 「직접 입력」으로 바꾸세요. 예전 번호는 다시 쓰지 않아요.';
  }
  function isGone(gone, letter) { return !!letter && (gone || []).some(function (d) { return d.doc_no === letter.doc_no; }); }

  // 직접 입력 번호 나누기. items = [{key, seq}] , look = lookup() 결과
  //  → [{key, seq, state, row}] state: 'link'(대장에 있고 연결 가능) · 'used'(다른 공문·서류가 씀/취소됨 — 연결 안 함)
  //                                    · 'missing'(대장에 없음 — 새 줄 만들기 물음) · 'future'(아직 안 받은 번호 — 멈춤)
  function classify(items, look) {
    var by = {}; (look.rows || []).forEach(function (r) { by[r.seq] = r; });
    return items.map(function (it) {
      var row = by[it.seq];
      var state = !row ? (it.seq > (look.max || 0) ? 'future' : 'missing')
        : (row.doc_log_id || row.status !== 'issued' || row.kind === 'letter') ? 'used' : 'link';
      return { key: it.key, seq: it.seq, state: state, row: row || null };
    });
  }
  // 대장 줄 설명(경고 문구용)
  function describe(row) {
    if (!row) return '';
    var what = row.doc_log_id ? '다른 서류' : row.kind === 'letter' ? '공문 작성' : row.imported ? '예전 대장' : '번호만 받은 공문';
    return row.doc_no + ' — ' + what + (row.status === 'canceled' ? '(취소됨)' : row.status === 'rejected' ? '(반려됨)' : row.status === 'draft' ? '(임시)' : '') + (row.title ? ' 「' + row.title + '」' : '');
  }

  // ── 같은 용역 다시 만들기(2026-12-02) ───────────────────────────────────────
  // 그 프로젝트로 이 서류를 만든 마지막 발급 이력의 번호 중 대장에 아직 살아 있는 것(발급 상태 · 이 서류 공문)
  //  → { log, at, year, letters:[{id, seq, doc_no, via}] } 또는 null
  function prior(sb, def, projectId) {
    if (!projectId) return Promise.resolve(null);
    var c = cfg(def);
    return sb.from('doc_issue_logs').select('id, created_at, detail').eq('doc_type', def.key).eq('project_id', projectId)
      .order('created_at', { ascending: false }).limit(20).then(function (r) {
        if (r.error) return null;
        var log = (r.data || []).filter(function (l) { return ((l.detail && l.detail.letters) || []).some(function (x) { return x && x.seq; }); })[0];
        if (!log) return null;
        var ls = log.detail.letters.filter(function (x) { return x && x.seq; });
        var m = /(\d{2})-\d+/.exec(String(ls[0].doc_no || ''));
        var year = m ? 2000 + Number(m[1]) : Number(String(log.created_at).slice(0, 4));
        return lookup(sb, def, year, ls.map(function (x) { return x.seq; }).slice(0, 20)).then(function (look) {
          var by = {}; (look.rows || []).forEach(function (x) { by[x.seq] = x; });
          var alive = ls.map(function (x) { return by[x.seq]; }).filter(function (x) {
            return x && (x.status === 'issued' || x.status === 'draft') && x.kind === 'doc' && x.doc_type === c.docType;   // 임시 번호도 다시 씀(DB doc_letters_reuse 와 같게, 2026-12-03)
          });
          return alive.length ? { log: log.id, at: log.created_at, year: year,
            letters: alive.map(function (x) { return { id: x.id, seq: x.seq, doc_no: x.doc_no, via: x.via }; }) } : null;
        }, function () { return null; });
      }, function () { return null; });
  }
  // 「관보26-246호, 247호」
  function noText(letters) {
    return (letters || []).map(function (l, i) {
      var s = i ? String(l.seq) : String(l.doc_no || l.seq);
      return /호$/.test(s) ? s : s + '호';
    }).join(', ');
  }
  // 다시 쓰기: 자동 발급 경유(직접 입력 · 이미 번호 있는 경유 빼고)에 앞에서부터 예전 번호를 붙인다
  //  → { vias(복사본), used:[letter], drop:[letter](경유가 줄어 남는 번호) }
  function assign(vias, pr) {
    var out = vias.map(function (v) { return Object.assign({}, v); }), k = 0;
    out.forEach(function (v) {
      if (v.letter || v.mode === 'manual' || k >= pr.letters.length) return;
      var l = pr.letters[k++];
      v.letter = { id: l.id, seq: l.seq, doc_no: l.doc_no, reuse: true };
    });
    return { vias: out, used: pr.letters.slice(0, k), drop: pr.letters.slice(k) };
  }
  // 대장 고치기: keep = [{id, title, recipient, via, issued_date}](번호 그대로 · 제목·수신·경유·시행일만), drop = [id]
  //  (늘 취소 — 대장은 공식 기록이라 지우지 않음, DB doc_letters_reuse) → { kept, deleted:[](늘 빈 배열), canceled:[doc_no] }
  function reuse(sb, def, projectId, keep, drop) {
    if (!(keep && keep.length) && !(drop && drop.length)) return Promise.resolve({ kept: 0, deleted: [], canceled: [] });
    return sb.rpc('doc_letters_reuse', { p_doc: cfg(def).docType, p_project: projectId, p_keep: keep || [], p_drop: drop || [] }).then(err);
  }

  root.DocLetters = { yearOf: yearOf, parseNo: parseNo, titleOf: titleOf, issue: issue, lookup: lookup, register: register,
    link: link, cancel: cancel, classify: classify, describe: describe, removed: removed, goneFor: goneFor, isGone: isGone, goneText: goneText,
    prior: prior, noText: noText, assign: assign, reuse: reuse };
})(typeof window !== 'undefined' ? window : this);
