// home-dashboard v1.0.0 — ERP 연결 전 화면을 검증하는 메모리 전용 HomeData 구현입니다.
(function () {
  "use strict";

  // 회사 서버와 같은 계약으로 가짜 자료·권한·지연·오류·변경 알림을 제공합니다.
  var CARD_IDS = ["greeting", "weather", "today", "calendar", "notice", "poll"];
  var listeners = [];
  var nextPollId = 1;
  var nextOptionId = 1;
  var now = new Date();
  var me = { id: "staff-a", name: "직원 A", team: "테스트 팀", isAdminTeam: true };
  var failures = new URLSearchParams(window.location.search || "").getAll("fail").join(",").toLowerCase().split(",").map(function (value) { return value.trim(); });

  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function pad(value) { return String(value).padStart(2, "0"); }
  function localDateStr(date) {
    var korean = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    return korean.getUTCFullYear() + "-" + pad(korean.getUTCMonth() + 1) + "-" + pad(korean.getUTCDate());
  }
  function stamp(date) {
    var korean = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    return localDateStr(date) + "T" + pad(korean.getUTCHours()) + ":" + pad(korean.getUTCMinutes()) + ":" + pad(korean.getUTCSeconds()) + "+09:00";
  }
  function dayOffset(days) { return localDateStr(new Date(now.getTime() + days * 86400000)); }
  function required(value, label) {
    if (typeof value !== "string" || !value.trim()) throw new Error(label + "을(를) 입력하세요.");
    return value.trim();
  }
  function validDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("날짜를 YYYY-MM-DD 형식으로 입력하세요.");
    var parsed = new Date(value + "T00:00:00+09:00");
    if (!isFinite(parsed.getTime()) || localDateStr(parsed) !== value) throw new Error("존재하는 날짜를 입력하세요.");
    return value;
  }
  function validReturn(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) throw new Error("복귀 예정 시각과 시간대를 확인하세요.");
    validDate(value.slice(0, 10));
    if (!isFinite(Date.parse(value))) throw new Error("복귀 예정 시각을 확인하세요.");
    return value;
  }
  function notify(type) {
    listeners.slice().forEach(function (entry) {
      if (entry.active) {
        try { entry.callback({ type: type }); }
        catch (error) { /* 한 화면의 알림 오류가 다른 구독자나 저장 결과를 막지 않게 합니다. */ }
      }
    });
  }
  function request(group, method, args, action) {
    var input;
    var inputError = false;
    try { input = copy(args); } catch (error) { inputError = true; }
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          if (failures.indexOf("all") >= 0 || failures.indexOf(group) >= 0 || failures.indexOf(method.toLowerCase()) >= 0 || failures.indexOf(group + "s") >= 0) throw new Error("요청한 자료를 불러오거나 저장하지 못했습니다. 잠시 후 다시 시도하세요.");
          if (inputError) throw new Error("입력 자료의 형식을 확인하세요.");
          resolve(copy(action.apply(null, input)));
        } catch (error) { reject(error instanceof Error ? error : new Error("요청을 처리하지 못했습니다.")); }
      }, 300);
    });
  }
  var prefs = {
    theme: "light",
    greeting: { title: "오늘도 안전하고 차분하게", subtitle: "함께 확인할 업무 소식을 한곳에서 살펴보세요." },
    cards: CARD_IDS.map(function (id, index) { return { id: id, order: index, width: id === "today" ? "full" : "half", height: "normal", hidden: false }; })
  };
  var staff = Array.from({ length: 15 }, function (_, index) {
    var status = index % 5 === 4 ? "leave" : (index % 4 === 1 ? "trip" : "office");
    return {
      id: "staff-" + String.fromCharCode(97 + index), name: "직원 " + String.fromCharCode(65 + index), team: "테스트 팀",
      status: status, destination: status === "trip" ? "현장 " + (index + 1) : "",
      returnAt: status === "trip" ? stamp(new Date(now.getTime() + 3 * 3600000)) : null,
      leaveType: status === "leave" ? "연차" : "", updatedByName: "직원 A", updatedAt: stamp(now),
      canEdit: status !== "leave" && (index === 0 || index === 1 || index % 3 === 0)
    };
  });
  var events = [
    { id: "event-1", title: "주간 업무 공유", date: dayOffset(0), startTime: "09:30", endTime: "10:00", allDay: false },
    { id: "event-2", title: "자료 검토", date: dayOffset(1), startTime: "14:00", endTime: "15:00", allDay: false },
    { id: "event-3", title: "안전 점검", date: dayOffset(3), startTime: "", endTime: "", allDay: true },
    { id: "event-4", title: "협업 일정 확인", date: dayOffset(-2), startTime: "11:00", endTime: "11:30", allDay: false }
  ];
  var notices = Array.from({ length: 6 }, function (_, index) {
    return { id: "notice-" + (index + 1), title: ["공용 자료 확인 안내", "이번 주 업무 공유", "안전 점검 안내", "일정 확인 요청", "문서 정리 안내", "자료 보관 안내"][index], createdAt: stamp(new Date(now.getTime() - index * 86400000)), authorName: "직원 " + String.fromCharCode(65 + index) };
  });
  function initialPoll(id, title, date, closed, canManage) {
    var options = ["한식", "면 요리", "도시락"].map(function (name, index) { return { id: id + "-option-" + (index + 1), title: name, votes: [5, 3, 2][index] }; });
    return { id: id, title: title, date: date, closed: closed, createdByName: canManage ? me.name : "직원 B", canManage: canManage, totalVotes: 10, myOptionId: id === "poll-today" ? options[0].id : null, options: options };
  }
  var polls = [
    initialPoll("poll-today", "오늘 점심 메뉴", dayOffset(0), false, true),
    initialPoll("poll-tomorrow", "내일 점심 메뉴", dayOffset(1), false, false),
    initialPoll("poll-closed", "지난 점심 메뉴", dayOffset(-1), true, true)
  ];
  function findStaff(id) {
    var person = staff.find(function (item) { return item.id === id; });
    if (!person) throw new Error("직원을 찾을 수 없습니다. 현황을 새로 확인하세요.");
    if (!person.canEdit) throw new Error("이 직원의 출장 상태를 변경할 권한이 없습니다.");
    if (person.status === "leave") throw new Error("연차 상태는 이 화면에서 변경할 수 없습니다.");
    return person;
  }
  function findPoll(id, manage, open) {
    var poll = polls.find(function (item) { return item.id === id; });
    if (!poll) throw new Error("투표를 찾을 수 없습니다. 목록을 새로 확인하세요.");
    if (manage && !poll.canManage) throw new Error("이 투표를 관리할 권한이 없습니다.");
    if (open && poll.closed) throw new Error("마감된 투표는 변경할 수 없습니다.");
    return poll;
  }
  function findOption(poll, id) {
    var option = poll.options.find(function (item) { return item.id === id; });
    if (!option) throw new Error("후보를 찾을 수 없습니다. 투표를 새로 확인하세요.");
    return option;
  }
  function pollChanged(poll) {
    poll.totalVotes = poll.options.reduce(function (total, option) { return total + option.votes; }, 0);
    notify("poll"); return poll;
  }
  function candidate(value, options) {
    var title = required(value, "후보");
    if (options.some(function (option) { return option.title.toLowerCase() === title.toLowerCase(); })) throw new Error("같은 이름의 후보가 이미 있습니다.");
    return title;
  }
  function checkPrefs(value) {
    if (!value || (value.theme !== "light" && value.theme !== "dark") || !value.greeting || typeof value.greeting.title !== "string" || typeof value.greeting.subtitle !== "string" || !Array.isArray(value.cards) || value.cards.length !== CARD_IDS.length) throw new Error("화면 설정을 확인하세요.");
    var ids = [];
    var orders = [];
    value.cards.forEach(function (card) {
      if (!card || CARD_IDS.indexOf(card.id) < 0 || ids.indexOf(card.id) >= 0 || !Number.isInteger(card.order) || card.order < 0 || orders.indexOf(card.order) >= 0 || ["half", "full"].indexOf(card.width) < 0 || ["compact", "normal", "tall"].indexOf(card.height) < 0 || typeof card.hidden !== "boolean") throw new Error("카드의 순서·크기·숨김 설정을 확인하세요.");
      ids.push(card.id); orders.push(card.order);
    });
    return { theme: value.theme, greeting: { title: value.greeting.title, subtitle: value.greeting.subtitle }, cards: value.cards.map(function (card) { return { id: card.id, order: card.order, width: card.width, height: card.height, hidden: card.hidden }; }) };
  }

  window.HomeData = Object.freeze({
    getMe: function () { return request("me", "getMe", [], function () { return me; }); },
    getPrefs: function () { return request("prefs", "getPrefs", [], function () { return prefs; }); },
    savePrefs: function (value) { return request("prefs", "savePrefs", [value], function (input) { prefs = checkPrefs(input); return prefs; }); },
    getWeather: function () {
      return request("weather", "getWeather", [], function () {
        var config = window.HOME_CONFIG || {};
        return { label: typeof config.weatherLabel === "string" ? config.weatherLabel : "", updatedAt: stamp(now), current: { temp: 12, sky: "맑음", icon: "clear" }, hourly: Array.from({ length: 6 }, function (_, index) { return { time: stamp(new Date(now.getTime() + (index + 1) * 3600000)), temp: 12 + index, sky: index > 3 ? "구름 많음" : "맑음", icon: index > 3 ? "cloudy" : "clear", pop: index > 3 ? 30 : 0 }; }), error: null };
      });
    },
    getToday: function () { return request("today", "getToday", [], function () { return { date: localDateStr(new Date()), staff: staff }; }); },
    setTrip: function (userId, value) {
      return request("today", "setTrip", [userId, value], function (id, input) {
        var person = findStaff(id);
        if (!input || typeof input !== "object") throw new Error("출장 정보를 입력하세요.");
        var destination = required(input.destination, "출장 목적지");
        var returnAt = validReturn(input.returnAt);
        person.status = "trip"; person.destination = destination; person.returnAt = returnAt; person.leaveType = ""; person.updatedByName = me.name; person.updatedAt = stamp(new Date());
        notify("today"); return person;
      });
    },
    clearTrip: function (userId) {
      return request("today", "clearTrip", [userId], function (id) {
        var person = findStaff(id);
        person.status = "office"; person.destination = ""; person.returnAt = null; person.leaveType = ""; person.updatedByName = me.name; person.updatedAt = stamp(new Date());
        notify("today"); return person;
      });
    },
    getEvents: function (fromDate, toDate) {
      return request("event", "getEvents", [fromDate, toDate], function (from, to) {
        validDate(from); validDate(to); if (from > to) throw new Error("일정 시작일과 종료일의 순서를 확인하세요.");
        return events.filter(function (event) { return event.date >= from && event.date <= to; }).sort(function (a, b) { return (a.date + a.startTime).localeCompare(b.date + b.startTime); });
      });
    },
    getNotices: function (limit) {
      return request("notice", "getNotices", [limit === undefined ? 5 : limit], function (count) {
        if (!Number.isInteger(count) || count < 0) throw new Error("공지 개수를 올바르게 입력하세요."); return notices.slice(0, count);
      });
    },
    listPolls: function () { return request("poll", "listPolls", [], function () { return polls; }); },
    createPoll: function (value) {
      return request("poll", "createPoll", [value], function (input) {
        if (!input || typeof input !== "object") throw new Error("투표 정보를 입력하세요.");
        var title = required(input.title, "투표 제목"); var date = validDate(input.date);
        if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 12) throw new Error("후보를 2개 이상 12개 이하로 입력하세요.");
        var options = [];
        input.options.forEach(function (name) { options.push({ title: candidate(name, options), votes: 0 }); });
        var id = "poll-new-" + nextPollId++;
        options.forEach(function (option) { option.id = id + "-option-" + nextOptionId++; });
        var poll = { id: id, title: title, date: date, closed: false, createdByName: me.name, canManage: true, totalVotes: 0, myOptionId: null, options: options };
        polls.unshift(poll); return pollChanged(poll);
      });
    },
    vote: function (pollId, optionId) {
      return request("poll", "vote", [pollId, optionId], function (id, option) {
        var poll = findPoll(id, false, true); var chosen = findOption(poll, option);
        if (poll.myOptionId === chosen.id) return poll;
        if (poll.myOptionId) findOption(poll, poll.myOptionId).votes--;
        chosen.votes++; poll.myOptionId = chosen.id; return pollChanged(poll);
      });
    },
    unvote: function (pollId) {
      return request("poll", "unvote", [pollId], function (id) {
        var poll = findPoll(id, false, true);
        if (!poll.myOptionId) return poll;
        findOption(poll, poll.myOptionId).votes--; poll.myOptionId = null; return pollChanged(poll);
      });
    },
    addOption: function (pollId, title) {
      return request("poll", "addOption", [pollId, title], function (id, name) {
        var poll = findPoll(id, true, true);
        if (poll.options.length >= 12) throw new Error("후보는 최대 12개까지 등록할 수 있습니다.");
        var label = candidate(name, poll.options);
        poll.options.push({ id: id + "-added-" + nextOptionId++, title: label, votes: 0 }); return pollChanged(poll);
      });
    },
    removeOption: function (pollId, optionId) {
      return request("poll", "removeOption", [pollId, optionId], function (id, option) {
        var poll = findPoll(id, true, true); var chosen = findOption(poll, option);
        if (poll.options.length <= 2) throw new Error("투표 후보는 최소 2개를 유지해야 합니다.");
        poll.options = poll.options.filter(function (item) { return item.id !== chosen.id; });
        if (poll.myOptionId === chosen.id) poll.myOptionId = null; return pollChanged(poll);
      });
    },
    closePoll: function (pollId) { return request("poll", "closePoll", [pollId], function (id) { var poll = findPoll(id, true, true); poll.closed = true; return pollChanged(poll); }); },
    deletePoll: function (pollId) { return request("poll", "deletePoll", [pollId], function (id) { var poll = findPoll(id, true, false); polls = polls.filter(function (item) { return item.id !== poll.id; }); notify("poll"); return true; }); },
    subscribe: function (callback) {
      if (typeof callback !== "function") throw new Error("변경 알림을 받을 함수를 전달하세요.");
      var entry = { callback: callback, active: true }; listeners.push(entry);
      return function () { entry.active = false; listeners = listeners.filter(function (item) { return item !== entry; }); };
    }
  });
}());
