// home-dashboard v1.0.0 | 실제 화면의 배치·권한·저장·구독을 검증하는 시험 전용 코드입니다.
(function () {
  'use strict';
  var root = document.getElementById('home-dashboard');
  var original = window.HomeData;
  var instance = null;
  var calls = {};
  var listeners = new Set();
  var overrides = {};
  var results = [];
  window.__hdQaResults = results;
  var openedNotice = '';
  var resizeListeners = new Set();
  var nativeAdd = window.addEventListener;
  var nativeRemove = window.removeEventListener;
  window.addEventListener = function (type, callback, options) {
    if (type === 'resize') resizeListeners.add(callback);
    return nativeAdd.call(window, type, callback, options);
  };
  window.removeEventListener = function (type, callback, options) {
    if (type === 'resize') resizeListeners.delete(callback);
    return nativeRemove.call(window, type, callback, options);
  };
  var wrapped = {};
  Object.keys(original).forEach(function (name) {
    wrapped[name] = function () {
      var args = Array.prototype.slice.call(arguments);
      if (!calls[name]) calls[name] = [];
      calls[name].push(args);
      if (name === 'subscribe') {
        var callback = args[0];listeners.add(callback);
        var unsubscribe = original.subscribe(callback);
        return function () { listeners.delete(callback);unsubscribe(); };
      }
      if (overrides[name]) return overrides[name].apply(null, args);
      return original[name].apply(original, args);
    };
  });
  window.HomeData = wrapped;
  function check(ok, name) { results.push({ name: name, passed: !!ok });if (!ok) throw new Error(name); }
  function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  async function until(test, name, timeout) {
    var end = performance.now() + (timeout || 6000);
    while (performance.now() < end) { if (test()) return;await delay(50); }
    throw new Error('기다린 화면을 찾지 못했습니다: ' + name);
  }
  function visible(node) { return !!node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' && getComputedStyle(node).display !== 'none'; }
  function button(text, scope) {
    var all = Array.from((scope || root).querySelectorAll('button'));
    return all.find(function (node) { return visible(node) && (node.textContent.trim() === text || node.getAttribute('aria-label') === text); }) || all.find(function (node) { return visible(node) && node.textContent.indexOf(text) >= 0; });
  }
  function card(id) { return root.querySelector('[data-card-id="' + id + '"]') || root.querySelector('[data-card="' + id + '"]') || root.querySelector('.hd-card-' + id); }
  function click(node, name) { check(!!node, name + ' 버튼 존재');check(!node.disabled, name + ' 버튼 사용 가능');node.click(); }
  function input(node, value) {
    check(!!node, '입력 요소 존재');
    var prototype = node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : node.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function emit(type) { listeners.forEach(function (callback) { callback({ type: type }); }); }
  function count(name) { return (calls[name] || []).length; }
  function dialog() { return document.querySelector('[role="dialog"]') || document.querySelector('.hd-modal'); }
  function disabledOrAbsent(node) { return !node || !visible(node) || node.disabled; }
  function field(text, scope) {
    var labels = Array.from((scope || dialog() || root).querySelectorAll('label'));
    var key = text.replace(/\s/g, '');
    var label = labels.find(function (node) { return node.textContent.replace(/\s/g, '').indexOf(key) >= 0; });
    return label && (label.querySelector('input,textarea,select') || document.getElementById(label.htmlFor));
  }
  async function mount() {
    instance = window.HomeDashboard(root, { onOpenNotice: function (id) { openedNotice = id; } });
    check(instance && typeof instance.destroy === 'function', '공개 진입점은 destroy를 반환');
    await until(function () { return ['greeting', 'weather', 'today', 'calendar', 'notice', 'poll'].every(function (id) { return !!card(id); }); }, '카드 6개');
    await delay(650);
    return instance;
  }
  async function renderCase(width, theme) {
    var prefs = await original.getPrefs();prefs.theme = theme;
    prefs.cards.forEach(function (item, index) { item.order = index;item.hidden = false;item.width = item.id === 'today' ? 'full' : 'half';item.height = 'normal'; });
    await original.savePrefs(prefs);await mount();
    var localChecks = [];
    function verify(ok, name) { localChecks.push({ name: name, passed: !!ok });check(ok, width + '/' + theme + ': ' + name); }
    verify(Math.abs(window.innerWidth - width) <= 1, '요청한 CSS 화면 폭');
    verify(document.documentElement.scrollWidth <= width + 1 && document.body.scrollWidth <= width + 1, '페이지 가로 넘침 없음');
    var ids = ['greeting', 'weather', 'today', 'calendar', 'notice', 'poll'];
    verify(ids.every(function (id) { return visible(card(id)); }), '기본 카드 6개 표시');
    verify(root.textContent.indexOf('직원 A') >= 0, '직원 현황 로드 완료');
    var edit = button('화면 편집');
    var mobile = width <= (Number(window.HOME_CONFIG.mobileMaxWidth) || 768);
    verify(mobile ? !visible(edit) : visible(edit), '모바일 편집 숨김 / 데스크톱 편집 표시');
    if (mobile) {
      var boxes = ids.map(function (id) { return card(id).getBoundingClientRect(); });
      verify(boxes.every(function (box) { return Math.abs(box.left - boxes[0].left) <= 1 && Math.abs(box.width - boxes[0].width) <= 1; }), '모바일 한 열 배치');
    }
    verify(listeners.size === 1, '재호출 후 중복 HomeData 구독 없음');
    return { width: width, theme: theme, passed: true, checks: localChecks, pageWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight };
  }
  async function subscriptions() {
    var methods = ['getMe', 'getPrefs', 'getWeather', 'getToday', 'getEvents', 'getNotices', 'listPolls'];
    var mapping = { weather: 'getWeather', today: 'getToday', event: 'getEvents', notice: 'getNotices', poll: 'listPolls' };
    for (var type of Object.keys(mapping)) {
      var before = {};methods.forEach(function (method) { before[method] = count(method); });
      emit(type);await delay(500);
      methods.forEach(function (method) { check(count(method) - before[method] === (method === mapping[type] ? 1 : 0), type + ' 알림은 해당 카드만 조회: ' + method); });
    }
  }
  async function dataErrorsAndRights() {
    var snapshots = { today: await original.getToday(), poll: await original.listPolls() };
    overrides.getToday = function () { var data = JSON.parse(JSON.stringify(snapshots.today));data.staff.forEach(function (person) { person.canEdit = false; });return Promise.resolve(data); };
    emit('today');await delay(450);
    check(disabledOrAbsent(button('출장', card('today'))) && disabledOrAbsent(button('복귀', card('today'))), 'canEdit=false인 직원 현황은 출장·복귀 수정 불가');
    check(!button('직원 추가', card('today')) && !button('직원 삭제', card('today')) && !button('이름 수정', card('today')), 'ERP 직원 명단 편집 기능 없음');
    delete overrides.getToday;emit('today');await delay(450);
    overrides.listPolls = function () { var data = JSON.parse(JSON.stringify(snapshots.poll));data.forEach(function (poll) { poll.canManage = false; });return Promise.resolve(data); };
    emit('poll');await delay(450);
    check(disabledOrAbsent(button('투표 관리', card('poll'))), 'canManage=false면 후보·마감·삭제 관리 버튼 비활성');
    overrides.listPolls = function () { var data = JSON.parse(JSON.stringify(snapshots.poll));data.forEach(function (poll) { poll.closed = true;poll.canManage = true; });return Promise.resolve(data); };
    emit('poll');await delay(450);
    check(disabledOrAbsent(button('투표 취소', card('poll'))) && disabledOrAbsent(button('후보 추가', card('poll'))), '마감 후 취소·후보 추가 금지');
    click(button('투표 관리', card('poll')), '마감 투표 관리');await until(dialog, '마감 투표 관리 창');
    check(visible(button('투표 삭제', dialog())) && !button('투표 삭제', dialog()).disabled, '관리자는 마감 투표 전체 삭제 가능');
    check(Array.from(dialog().querySelectorAll('.hd-manage-option button')).every(function (node) { return node.disabled; }), '마감 투표의 개별 후보 삭제 비활성');
    click(button('닫기', dialog()), '마감 투표 관리 닫기');await until(function () { return !dialog(); }, '관리창 닫힘');
    delete overrides.listPolls;emit('poll');await delay(450);
    var groups = { today: 'getToday', poll: 'listPolls', notice: 'getNotices', event: 'getEvents', weather: 'getWeather' };
    for (var type of Object.keys(groups)) {
      var method = groups[type], message = '합성 오류: ' + type;
      overrides[method] = (function (text) { return function () { return Promise.reject(new Error(text)); }; }(message));
      emit(type);await delay(450);
      check(card(type === 'event' ? 'calendar' : type).textContent.indexOf(message) >= 0, type + ' 데이터 실패를 해당 카드에서 표시');
      delete overrides[method];emit(type);await delay(450);
      check(card(type === 'event' ? 'calendar' : type).textContent.indexOf(message) < 0, type + ' 데이터 복구 후 오류 해제');
    }
    overrides.getWeather = function () { return Promise.resolve({ label: '', updatedAt: '2026-12-01T14:22:00+09:00', current: { temp: null, sky: '', icon: '' }, hourly: [], error: '합성 날씨 제공 오류' }); };
    emit('weather');await delay(450);
    check(card('weather').textContent.indexOf('합성 날씨 제공 오류') >= 0, '날씨 응답 error를 표시');
    check(!/undefined|NaN|null|0°/.test(card('weather').textContent), '없는 날씨 값을 0이나 오류 문자열로 만들지 않음');
    check(card('weather').textContent.indexOf('14:22') >= 0 || card('weather').textContent.indexOf('12. 1') >= 0 || card('weather').textContent.indexOf('12/1') >= 0, '오류 날씨의 마지막 갱신 시각 표시');
    delete overrides.getWeather;emit('weather');await delay(450);
  }
  async function textAndDate() {
    var prefs = await original.getPrefs();var saved = JSON.parse(JSON.stringify(prefs));
    var payload = '<img src=x onerror="window.__hdXss=1">';
    prefs.greeting = { title: payload, subtitle: '<script>window.__hdXss=2</script>' };
    await original.savePrefs(prefs);await mount();
    check(card('greeting').textContent.indexOf(payload) >= 0 && card('greeting').querySelector('img[src="x"],script') === null && window.__hdXss === 0, '사용자 인사 문자열을 HTML로 실행하지 않음');
    await original.savePrefs(saved);await mount();
    var DateOriginal = window.Date;
    var fixed = DateOriginal.parse('2026-12-13T15:30:00Z');
    window.Date = class extends DateOriginal { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } };
    try {
      await mount();var range = calls.getEvents[calls.getEvents.length - 1];
      check(range[0] === '2026-12-14' && range[1] === '2026-12-20', '한국시간 월요일 경계의 주간 일정은 월~일 포함');
    } finally { window.Date = DateOriginal; }
    await mount();
  }
  async function greetingAndTripFlow() {
    click(button('문구 수정', card('greeting')), '인사 편집');await until(dialog, '인사 편집창');
    input(field('제목'), '합성 검증 인사');input(field('설명'), '사용자별 설명 저장 확인');await delay(50);
    overrides.savePrefs = function () { return Promise.reject(new Error('합성 인사 저장 오류')); };
    click(button('문구 저장', dialog()), '인사 문구 저장');await delay(150);
    check(dialog() && dialog().textContent.indexOf('합성 인사 저장 오류') >= 0, '인사 저장 실패 시 편집창과 오류 유지');
    delete overrides.savePrefs;click(button('문구 저장', dialog()), '인사 문구 다시 저장');
    await until(function () { return !dialog(); }, '인사 저장 후 닫힘');
    var prefs = await original.getPrefs();check(prefs.greeting.title === '합성 검증 인사' && prefs.greeting.subtitle === '사용자별 설명 저장 확인', '인사 문구 HomeData 저장');
    check(card('greeting').textContent.indexOf('합성 검증 인사') >= 0, '저장한 인사를 즉시 표시');
    var today = await original.getToday();var editable = today.staff.find(function (person) { return person.canEdit && person.status === 'office'; });
    check(!!editable, '편집 가능한 합성 직원 존재');
    function personNode() { return card('today').querySelector('[data-staff-id="' + editable.id + '"]'); }
    check(card('today').querySelectorAll('[data-staff-id]').length === 15, '직원 15명을 바둑판으로 표시');
    var leave = today.staff.find(function (person) { return person.status === 'leave'; });
    var leaveNode = card('today').querySelector('[data-staff-id="' + leave.id + '"]');check(!button('출장', leaveNode) && !button('복귀', leaveNode), '연차 직원에게 변경 버튼 없음');
    click(button('출장', personNode()), '직원 출장');await until(dialog, '출장 창');
    var before = count('setTrip');click(button('출장 저장', dialog()), '목적지 없는 출장 저장');await delay(100);check(count('setTrip') === before, '목적지 필수 검증');
    input(field('목적지'), '합성 검토 현장');input(field('복귀 예정'), '');await delay(50);
    overrides.setTrip = function () { return Promise.reject(new Error('합성 출장 저장 오류')); };
    click(button('출장 저장', dialog()), '출장 저장 오류 시험');await delay(150);
    check(dialog() && dialog().textContent.indexOf('합성 출장 저장 오류') >= 0 && field('목적지').value === '합성 검토 현장', '출장 실패 시 입력과 오류 보존');
    delete overrides.setTrip;click(button('출장 저장', dialog()), '출장 다시 저장');
    await until(function () { return !dialog() && personNode().textContent.indexOf('합성 검토 현장') >= 0; }, '출장 표시 갱신');
    var callArgs = calls.setTrip[calls.setTrip.length - 1];check(callArgs[0] === editable.id && callArgs[1].returnAt === null, '미선택 복귀 예정은 null 전달');
    check(personNode().className.indexOf('trip') >= 0 && personNode().querySelector('.hd-person-updated').textContent.trim().length > 0, '출장 색상과 마지막 변경자·시각 표시');
    click(button('복귀', personNode()), '직원 복귀');await until(function () { return personNode().className.indexOf('office') >= 0; }, '복귀 표시 갱신');
    check((await original.getToday()).staff.find(function (person) { return person.id === editable.id; }).status === 'office', '복귀를 HomeData에 저장');
    var notice = card('notice').querySelector('button');click(notice, '공지 열기');await delay(50);check(openedNotice.length > 0, '공지 클릭은 options.onOpenNotice(id) 호출');
  }
  async function pollFlow() {
    click(button('새 투표', card('poll')), '새 투표');await until(dialog, '투표 만들기 창');
    input(field('제목'), '합성 동작 검증 투표');input(field('날짜'), (await original.getToday()).date);input(field('후보'), '후보 하나');await delay(50);
    var before = count('createPoll');click(button('투표 만들기', dialog()), '후보 최소 수 검사');await delay(80);
    check(count('createPoll') === before && dialog().textContent.indexOf('2~12') >= 0, '후보 1개는 저장 전 거절');
    input(field('후보'), Array.from({ length: 13 }, function (_, i) { return '후보 ' + i; }).join('\n'));await delay(50);click(button('투표 만들기', dialog()), '후보 최대 수 검사');await delay(80);
    check(count('createPoll') === before, '후보 13개는 저장 전 거절');
    input(field('후보'), '검증 후보 A\n검증 후보 B');await delay(50);
    overrides.createPoll = function () { return Promise.reject(new Error('합성 투표 생성 오류')); };
    click(button('투표 만들기', dialog()), '투표 생성 오류 검사');await delay(120);
    check(dialog().textContent.indexOf('합성 투표 생성 오류') >= 0 && field('제목').value === '합성 동작 검증 투표', '투표 생성 실패 시 입력 유지');
    delete overrides.createPoll;click(button('투표 만들기', dialog()), '투표 생성 재시도');
    await until(function () { return !dialog() && card('poll').querySelector('.hd-poll-detail h3').textContent === '합성 동작 검증 투표'; }, '새 투표가 메인에 즉시 표시');
    var poll = (await original.listPolls()).find(function (item) { return item.title === '합성 동작 검증 투표'; });check(!!poll, '새 투표 저장 완료');
    function option(id) { return card('poll').querySelector('.hd-poll-option[data-option-id="' + id + '"]'); }
    overrides.vote = function () { return Promise.reject(new Error('합성 투표 참여 오류')); };
    click(option(poll.options[0].id), '투표 오류 검사');await delay(120);check(card('poll').textContent.indexOf('합성 투표 참여 오류') >= 0 && option(poll.options[0].id).getAttribute('aria-pressed') === 'false', '참여 실패 시 선택값을 임의 반영하지 않음');
    delete overrides.vote;click(option(poll.options[0].id), '첫 후보 투표');await until(function () { return option(poll.options[0].id).getAttribute('aria-pressed') === 'true' && !option(poll.options[0].id).disabled; }, '첫 후보 선택');
    click(option(poll.options[1].id), '투표 바꾸기');await until(function () { return option(poll.options[1].id).getAttribute('aria-pressed') === 'true' && !option(poll.options[1].id).disabled; }, '바뀐 후보 선택');
    check((await original.listPolls()).find(function (item) { return item.id === poll.id; }).totalVotes === 1, '투표 변경이 중복 표를 만들지 않음');
    click(button('내 투표 취소', card('poll')), '투표 취소');await until(function () { return !button('내 투표 취소', card('poll')); }, '투표 취소 표시');
    check((await original.listPolls()).find(function (item) { return item.id === poll.id; }).myOptionId === null, '투표 취소 저장');
    click(button('투표 관리', card('poll')), '투표 관리');await until(dialog, '투표 관리 창');
    check(Array.from(dialog().querySelectorAll('.hd-manage-option button')).every(function (node) { return node.disabled; }), '후보 2개일 때 개별 삭제 금지');
    input(field('후보 추가'), '검증 후보 C');await delay(50);click(button('추가', dialog()), '후보 추가');await until(function () { return dialog().querySelectorAll('.hd-manage-option').length === 3; }, '추가 후보 표시');
    poll = (await original.listPolls()).find(function (item) { return item.id === poll.id; });var third = poll.options.find(function (item) { return item.title === '검증 후보 C'; });check(!!third, '추가 후보 저장');
    click(button('삭제', dialog().querySelector('[data-option-id="' + third.id + '"]')), '후보 삭제 요청');await delay(50);check(dialog().querySelector('.hd-confirm-panel'), '후보 삭제 확인창');
    click(button('돌아가기', dialog()), '후보 삭제 취소');await delay(50);check(dialog().querySelectorAll('.hd-manage-option').length === 3, '삭제 취소는 후보 유지');
    click(button('삭제', dialog().querySelector('[data-option-id="' + third.id + '"]')), '후보 삭제 재요청');await delay(50);click(button('삭제 확인', dialog()), '후보 삭제 확인');await until(function () { return dialog().querySelectorAll('.hd-manage-option').length === 2; }, '삭제 후 후보 2개');
    click(button('투표 마감', dialog()), '투표 마감 요청');await delay(50);check(dialog().querySelector('.hd-confirm-panel'), '마감 확인창');click(button('마감 확인', dialog()), '투표 마감 확인');
    await until(function () { return dialog().textContent.indexOf('마감된 투표') >= 0; }, '마감 표시');
    check(!button('투표 마감', dialog()) && !field('후보 추가'), '마감 후 후보 편집과 재마감 없음');
    click(button('닫기', dialog()), '마감 관리창 닫기');await until(function () { return !dialog(); }, '마감 창 닫힘');
    await until(function () { return card('poll').querySelector('.hd-poll-detail .hd-badge').textContent === '마감'; }, '마감 후 메인 재조회 완료');
    check(Array.from(card('poll').querySelectorAll('.hd-poll-option')).every(function (node) { return node.disabled; }), '마감된 투표의 참여 버튼 모두 비활성');
    click(button('투표 관리', card('poll')), '마감 투표 삭제 관리');await until(dialog, '마감 투표 관리');click(button('투표 삭제', dialog()), '투표 삭제 요청');await delay(50);click(button('삭제 확인', dialog()), '투표 삭제 확인');
    await until(function () { return !dialog(); }, '투표 삭제 완료');check(!(await original.listPolls()).some(function (item) { return item.id === poll.id; }), '관리자가 마감 투표 전체 삭제');
    await delay(500);
    var tomorrow = (await original.listPolls()).find(function (item) { return item.id === 'poll-tomorrow'; });
    input(field('투표 날짜', card('poll')), tomorrow.date);await delay(80);check(card('poll').querySelector('[data-poll-id]').getAttribute('data-poll-id') === tomorrow.id, '날짜 선택으로 다른 날 투표 표시');
    input(field('등록된 투표', card('poll')), 'poll-today');await delay(80);check(card('poll').querySelector('[data-poll-id]').getAttribute('data-poll-id') === 'poll-today', '등록 목록 선택으로 날짜와 투표 동시 변경');
  }
  async function preferenceFlow() {
    var baseline = await original.getPrefs();
    click(button('화면 편집'), '화면 편집');await until(dialog, '카드 편집 창');
    var weather = dialog().querySelector('[data-layout-id="weather"]');
    input(field('폭', weather), 'full');input(field('높이', weather), 'tall');await delay(50);
    click(button('날씨 위로', weather), '카드 순서 변경');await delay(50);
    var notice = dialog().querySelector('[data-layout-id="notice"]');notice.querySelector('input[type="checkbox"]').click();await delay(50);
    click(button('화면 저장', dialog()), '화면 설정 저장');await until(function () { return !dialog() && !card('notice'); }, '카드 숨김 반영');
    var saved = await original.getPrefs();var savedWeather = saved.cards.find(function (item) { return item.id === 'weather'; });
    check(savedWeather.order === 0 && savedWeather.width === 'full' && savedWeather.height === 'tall', '순서·폭·높이가 HomeData에 저장');
    check(saved.cards.find(function (item) { return item.id === 'notice'; }).hidden && card('weather').className.indexOf('hd-width-full') >= 0 && card('weather').className.indexOf('hd-height-tall') >= 0, '저장한 크기·숨김 표시');
    check(root.querySelector('[data-card-id]').getAttribute('data-card-id') === 'weather', '카드 순서가 메인에 반영');
    var currentTheme = root.querySelector('[data-theme]').getAttribute('data-theme');click(button(currentTheme === 'dark' ? '밝게' : '어둡게'), '테마 바꾸기');
    await until(function () { return root.querySelector('[data-theme]').getAttribute('data-theme') !== currentTheme; }, '테마 즉시 반영');
    check((await original.getPrefs()).theme !== currentTheme, '테마 HomeData 저장');
    await original.savePrefs(baseline);await mount();
    var configuration = Object.assign({}, window.HOME_CONFIG);window.HOME_CONFIG = Object.assign({}, configuration, { companyName: '다른 시험 테넌트', weatherLabel: '다른 시험 지역', primaryColor: '#934fc2', mobileMaxWidth: 1500 });
    await mount();check(root.textContent.indexOf('다른 시험 테넌트') >= 0 && root.textContent.indexOf('다른 시험 지역') >= 0, '테넌트 이름·지역을 설정으로 교체');
    check(getComputedStyle(root.querySelector('.hd-dashboard')).getPropertyValue('--hd-primary').trim() === '#934fc2', '브랜드 색은 HOME_CONFIG로 교체');
    check(!button('화면 편집') && root.querySelector('.hd-mobile'), '설정한 모바일 기준 폭 적용');
    window.HOME_CONFIG = configuration;await mount();
  }
  async function concurrentPollFlow() {
    var a = await original.createPoll({ title: '경쟁 상태 검증 A', date: '2030-05-15', options: ['A 후보 1', 'A 후보 2'] });
    var injected = [a];overrides.listPolls = function () { return Promise.resolve(JSON.parse(JSON.stringify(injected))); };
    await mount();check(card('poll').querySelector('[data-poll-id]').getAttribute('data-poll-id') === a.id, '오늘 투표가 없으면 다가오는 투표 자동 선택');
    click(button('투표 관리', card('poll')), '자동 선택 투표 관리');await until(dialog, '자동 선택 관리창');click(button('투표 삭제', dialog()), '동시 수정 전 삭제 확인창');await delay(50);
    var oldConfirm = button('삭제 확인', dialog());
    var b = await original.createPoll({ title: '경쟁 상태 검증 B', date: a.date, options: ['B 후보 1', 'B 후보 2'] });
    injected = [b, a];emit('poll');await delay(450);
    check(card('poll').querySelector('[data-poll-id]').getAttribute('data-poll-id') === a.id && dialog() && dialog().textContent.indexOf('경쟁 상태 검증 A') >= 0, '동일 날짜 새 투표가 앞에 와도 관리 대상 A 유지');
    injected = [b];await original.deletePoll(a.id);
    await until(function () { return !dialog(); }, '관리 대상 외부 삭제 후 확인창 종료');
    var before = count('deletePoll');oldConfirm.click();await delay(100);
    check(count('deletePoll') === before && (await original.listPolls()).some(function (poll) { return poll.id === b.id; }), '만료된 확인 버튼이 다른 투표 B를 삭제하지 않음');
    delete overrides.listPolls;await original.deletePoll(b.id);await mount();
    var base = await original.listPolls();var past = base.find(function (poll) { return poll.closed; });
    overrides.listPolls = function () { return Promise.resolve([past]); };await mount();
    check(card('poll').querySelector('[data-poll-id]').getAttribute('data-poll-id') === past.id, '오늘·다가오는 투표가 없으면 최근 투표 표시');
    delete overrides.listPolls;await mount();
  }
  async function pendingMutationCleanup() {
    var today = await original.getToday();var person = today.staff.find(function (item) { return item.canEdit && item.status === 'trip'; });
    check(!!person, '종료 경계 검사에 사용할 출장 직원');
    var release = null;overrides.clearTrip = function () { return new Promise(function (resolve) { release = resolve; }); };
    click(button('복귀', card('today').querySelector('[data-staff-id="' + person.id + '"]')), '지연된 복귀');await until(function () { return !!release; }, '복귀 요청 대기');
    instance.destroy();var before = count('getToday');release(Object.assign({}, person, { status: 'office', destination: '', returnAt: null }));await delay(150);
    check(count('getToday') === before && listeners.size === 0, 'destroy 뒤 복귀 완료는 새 현황 조회·구독을 만들지 않음');
    delete overrides.clearTrip;await mount();
    release = null;overrides.setTrip = function () { return new Promise(function (resolve) { release = resolve; }); };
    click(button('출장', card('today').querySelector('[data-staff-id="' + person.id + '"]')), '지연된 출장 창');await until(dialog, '지연된 출장 입력');input(field('목적지'), '종료 후 저장 확인');await delay(50);click(button('출장 저장', dialog()), '지연된 출장 저장');await until(function () { return !!release; }, '출장 요청 대기');
    instance.destroy();before = count('getToday');release(Object.assign({}, person, { destination: '종료 후 저장 확인' }));await delay(150);
    check(count('getToday') === before && listeners.size === 0, 'destroy 뒤 출장 완료는 새 현황 조회·구독을 만들지 않음');
    delete overrides.setTrip;await mount();
  }
  async function runFunctional() {
    await mount();
    check(root.textContent.indexOf(window.HOME_CONFIG.companyName) >= 0, '회사명은 HOME_CONFIG에서 표시');
    check(root.textContent.indexOf(window.HOME_CONFIG.weatherLabel) >= 0, '날씨 지역은 HOME_CONFIG에서 표시');
    check(count('getNotices') > 0 && calls.getNotices[calls.getNotices.length - 1][0] === 5, '최근 공지 5개 요청');
    check(listeners.size === 1, '초기 구독 한 개');
    await subscriptions();
    await greetingAndTripFlow();
    await pollFlow();
    await concurrentPollFlow();
    await preferenceFlow();
    await dataErrorsAndRights();
    await textAndDate();
    await pendingMutationCleanup();
    instance.destroy();await delay(100);check(listeners.size === 0, 'destroy 후 HomeData 구독 해제');check(resizeListeners.size === 0, 'destroy 후 resize 이벤트 해제');
    instance.destroy();check(listeners.size === 0, 'destroy 재호출 안전');await mount();check(listeners.size === 1, '정리 후 재마운트 단일 구독');
    return { passed: true, checks: results.length, details: results, subscriptionCount: listeners.size, resizeListenerCount: resizeListeners.size };
  }
  window.__hdQa = { renderCase: renderCase, runFunctional: runFunctional };
}());
