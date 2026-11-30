/* doc-letters.js — 서류(착수계 · 나중에 준공계·선금신청서·청구서 …) ↔ 공문 대장 연동 (전역 DocLetters, 2026-11-30)
 *
 * 공문이 들어가는 서류의 공통 흐름. 회사 값 없음(문서번호 모양은 DB 와 doc-defs.js 가 정한다).
 *   1) 경유처마다 번호 받는 방식: 'auto'(만들 때 DB issue_letter_numbers 로 받음, 기본) / 'manual'(직접 입력 — 새 번호 안 받음)
 *   2) 직접 입력 번호는 classify() 로 나눈다: 대장에 있음(연결) / 다른 공문·서류가 씀(경고, 연결 안 함) / 대장에 없음(새 줄 만들기 물음) / 아직 안 받은 번호(멈춤)
 *   3) 번호 받기 → 서류 만들기 → 발급 이력(doc_issue_logs) 저장 → link() 로 대장 줄에 이력 연결
 *   4) 만들기에 실패하면 받은 번호를 그대로 두고 다시 시도(같은 번호) 하거나 cancel() 로 취소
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
    return row.doc_no + ' — ' + what + (row.status === 'canceled' ? '(취소됨)' : '') + (row.title ? ' 「' + row.title + '」' : '');
  }

  root.DocLetters = { yearOf: yearOf, parseNo: parseNo, titleOf: titleOf, issue: issue, lookup: lookup, register: register,
    link: link, cancel: cancel, classify: classify, describe: describe };
})(typeof window !== 'undefined' ? window : this);
