// home-dashboard v1.0.0 — Node 기본 모듈과 격리된 메모리로 HomeData 계약을 검증합니다.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const sourcePath = path.join(__dirname, "..", "home-data.mock.js");
const source = fs.readFileSync(sourcePath, "utf8");
const tests = [];
const expected = ["getMe", "getPrefs", "savePrefs", "getWeather", "getToday", "setTrip", "clearTrip", "getEvents", "getNotices", "listPolls", "createPoll", "vote", "unvote", "addOption", "removeOption", "closePoll", "deletePoll", "subscribe"];
function check(value, name) { assert.ok(value, name); tests.push(name); }
function plain(value) { return JSON.parse(JSON.stringify(value)); }

// 실제 시계·브라우저·외부 서버 없이 지연 시간과 입력·출력 복사를 검사합니다.
function load(search = "", clock = "2026-12-10T03:00:00Z", realTimers = false, config = { weatherLabel: "표시 지역 테스트" }) {
  const timers = [];
  const NativeDate = Date;
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [clock])); }
    static now() { return new NativeDate(clock).getTime(); }
  }
  const window = { location: { search }, HOME_CONFIG: config };
  const sandbox = { window, Date: FixedDate, URLSearchParams, setTimeout: realTimers ? setTimeout : (callback, milliseconds) => { timers.push({ callback, milliseconds }); return timers.length; } };
  vm.runInNewContext(source, sandbox, { filename: sourcePath });
  check(Object.keys(window).sort().join(",") === "HOME_CONFIG,HomeData,location", "공개 전역은 HomeData 하나");
  check(Object.keys(window.HomeData).sort().join(",") === expected.slice().sort().join(","), "원문 API 이름과 개수 유지");
  function start(method, ...args) {
    const before = timers.length;
    const promise = window.HomeData[method](...args);
    check(promise && typeof promise.then === "function", method + "은 Promise 반환");
    if (!realTimers) check(timers.length === before + 1 && timers[timers.length - 1].milliseconds === 300, method + "은 300ms 지연");
    return promise;
  }
  function flush() { const pending = timers.splice(0); pending.forEach(timer => timer.callback()); }
  async function call(method, ...args) { const promise = start(method, ...args); flush(); return plain(await promise); }
  async function reject(method, args, name) {
    const promise = start(method, ...args);
    flush();
    await assert.rejects(promise, error => typeof error.message === "string" && /[가-힣]/.test(error.message));
    tests.push(name);
  }
  return { api: window.HomeData, window, start, flush, call, reject };
}

async function run() {
  const h = load();
  const me = await h.call("getMe");
  check(me.id === "staff-a" && me.name === "직원 A" && me.team === "테스트 팀", "사용자 자료는 일반 가명");
  me.name = "밖에서 변경";
  check((await h.call("getMe")).name === "직원 A", "사용자 반환값은 깊은 복사");
  const weather = await h.call("getWeather");
  check(weather.label === "표시 지역 테스트" && weather.error === null && weather.hourly.length === 6, "날씨 표시 지역은 HOME_CONFIG에서 읽음");
  check([weather.updatedAt, ...weather.hourly.map(item => item.time)].every(value => /\+09:00$/.test(value)), "날씨 시각에 한국 시간대 포함");
  check(weather.hourly.every(item => Number.isFinite(item.temp) && item.pop >= 0 && item.pop <= 100), "기온·강수확률 자료 존재");
  weather.current.temp = 999;
  check((await h.call("getWeather")).current.temp !== 999, "날씨 반환값을 바꿔도 원본 보존");
  h.window.HOME_CONFIG = {};
  check((await h.call("getWeather")).label === "", "표시 지역이 없으면 비워 둠");
  const prefs = await h.call("getPrefs");
  check(prefs.cards.length === 6 && prefs.theme === "light", "기본 카드 6개와 밝은 테마");
  prefs.theme = "dark"; prefs.greeting.title = "<img src=x onerror=alert(1)>"; prefs.cards[0].hidden = true;
  prefs.cards[0].width = "full"; prefs.cards[0].height = "tall";
  [prefs.cards[0].order, prefs.cards[1].order] = [prefs.cards[1].order, prefs.cards[0].order];
  const saving = h.start("savePrefs", prefs);
  prefs.theme = "light"; prefs.cards[0].hidden = false;
  h.flush(); const saved = plain(await saving);
  check(saved.theme === "dark" && saved.cards[0].hidden && saved.cards[0].width === "full" && saved.cards[0].height === "tall", "설정 호출 시점 입력 복사와 순서·폭·높이·숨김 저장");
  check(saved.greeting.title === "<img src=x onerror=alert(1)>", "사용자 문구는 실행하지 않는 문자열로 유지");
  saved.cards[0].order = 999;
  check((await h.call("getPrefs")).cards[0].order !== 999, "저장 결과도 원본과 분리");
  for (const alter of [value => { value.theme = "system"; }, value => { value.cards[0].id = "mail"; }, value => { value.cards[1].id = value.cards[0].id; }, value => { value.cards[0].hidden = "true"; }, value => { value.cards[0].order = -1; }, value => { value.cards[0].height = "giant"; }, value => { value.cards[0].width = "third"; }, value => { value.cards.pop(); }]) {
    const invalid = await h.call("getPrefs"); alter(invalid); await h.reject("savePrefs", [invalid], "잘못된 화면 설정 거절");
  }
  const cyclic = {}; cyclic.self = cyclic;
  await h.reject("savePrefs", [cyclic], "순환 입력도 동기 예외 대신 지연된 한국어 Promise 실패");
  check((await h.call("getPrefs")).theme === "dark", "설정 실패 뒤 이전 설정 보존");

  const today = await h.call("getToday");
  check(today.date === "2026-12-10" && today.staff.length === 15, "한국 업무 날짜와 직원 15명");
  check(new Set(today.staff.map(person => person.status)).size === 3 && today.staff.every((person, index) => person.name === "직원 " + String.fromCharCode(65 + index)), "사무실·출장·연차 및 가명 명단");
  const received = [];
  const stop = h.api.subscribe(event => { received.push(event.type); event.type = "바꿔도 다른 구독자에 영향 없음"; });
  check(typeof stop === "function", "subscribe는 즉시 해제 함수 반환");
  const isolated = [];
  const stopThrowing = h.api.subscribe(() => { throw new Error("시험 구독자 오류"); });
  const stopSecond = h.api.subscribe(event => isolated.push(event.type));
  const tripInput = { destination: "  시험 현장  ", returnAt: null };
  const tripPending = h.start("setTrip", "staff-a", tripInput); tripInput.destination = "늦은 변경";
  h.flush(); const trip = plain(await tripPending);
  check(trip.status === "trip" && trip.destination === "시험 현장" && trip.returnAt === null && trip.updatedByName === "직원 A" && /\+09:00$/.test(trip.updatedAt), "출장 저장·입력 복사·미선택 복귀 null·변경자/시각");
  check(received.join() === "today" && isolated.join() === "today", "독립적인 변경 알림과 구독자 예외 격리");
  check(today.staff[0].status === "office", "이전 현황 스냅샷은 후속 변경과 분리");
  trip.destination = "결과 변경";
  check((await h.call("getToday")).staff[0].destination === "시험 현장", "출장 반환값 복사");
  const timed = await h.call("setTrip", "staff-a", { destination: "다른 현장", returnAt: "2026-12-10T17:30:00+09:00" });
  check(timed.returnAt === "2026-12-10T17:30:00+09:00", "시간대가 있는 복귀 시각 유지");
  const clear = await h.call("clearTrip", "staff-a");
  check(clear.status === "office" && clear.destination === "" && clear.returnAt === null, "복귀 시 출장 자료 초기화");
  const denied = today.staff.find(person => person.status === "office" && !person.canEdit);
  const leave = today.staff.find(person => person.status === "leave");
  for (const person of [denied, leave]) {
    await h.reject("setTrip", [person.id, { destination: "현장", returnAt: null }], "권한 없는 직원·연차 출장 변경 거절");
    await h.reject("clearTrip", [person.id], "권한 없는 직원·연차 복귀 변경 거절");
  }
  await h.reject("setTrip", ["staff-a", { destination: "   " }], "출장 목적지 필수");
  for (const value of ["2026-12-10T17:30", "2026-02-30T12:00:00+09:00", "2026-12-10T25:00:00+09:00", "invalid"]) await h.reject("setTrip", ["staff-a", { destination: "현장", returnAt: value }], "잘못된 복귀 시각 거절");
  await h.reject("clearTrip", ["missing"], "삭제되거나 없는 직원 거절");
  const countBeforeStop = received.length; stop(); stop(); stopThrowing(); stopSecond();
  await h.call("setTrip", "staff-a", { destination: "새 현장" });
  check(received.length === countBeforeStop, "중복 해제 가능하며 해제 후 알림 없음");
  const remount = []; const stopRemount = h.api.subscribe(event => remount.push(event.type));
  await h.call("clearTrip", "staff-a"); stopRemount(); check(remount.join() === "today", "화면 재연결 시 중복 알림 없이 다시 구독");
  check(JSON.stringify((await h.call("getToday")).staff.find(person => person.id === leave.id)) === JSON.stringify(leave), "거절된 연차 자료는 그대로 유지");

  const events = await h.call("getEvents", "2026-12-08", "2026-12-13");
  check(events.length === 4 && events[0].date === "2026-12-08" && events[3].date === "2026-12-13", "일정 시작·끝 날짜 양쪽 포함");
  check(events.every(event => event.allDay || /^\d\d:\d\d$/.test(event.startTime)), "일정 시간만 있는 값은 HH:mm");
  check((await h.call("getEvents", "2026-12-10", "2026-12-10")).length === 1, "동일 날짜 범위 포함");
  await h.reject("getEvents", ["2026-12-13", "2026-12-08"], "역순 일정 범위 거절");
  await h.reject("getEvents", ["2026-02-30", "2026-03-01"], "존재하지 않는 일정 날짜 거절");
  const notices = await h.call("getNotices"); check(notices.length === 5, "최근 공지 기본 5개");
  check(notices.every((notice, index) => /\+09:00$/.test(notice.createdAt) && (index === 0 || notices[index - 1].createdAt >= notice.createdAt)), "공지 시간대와 최신 순서");
  check((await h.call("getNotices", 0)).length === 0 && (await h.call("getNotices", 2)).length === 2, "요청 공지 수 적용");
  await h.reject("getNotices", [-1], "음수 공지 수 거절");
  await h.reject("getNotices", [2.5], "소수 공지 수 거절");
  events[0].title = "변경"; notices[0].title = "변경";
  check((await h.call("getEvents", "2026-12-08", "2026-12-13"))[0].title !== "변경" && (await h.call("getNotices"))[0].title !== "변경", "읽기 전용 일정·공지 반환값 복사");

  const initialPolls = await h.call("listPolls");
  check(initialPolls.length === 3 && initialPolls[0].date === "2026-12-10" && initialPolls[1].date === "2026-12-11" && initialPolls[2].closed, "오늘·내일·마감 투표 3개");
  const pollSignals = []; const stopPoll = h.api.subscribe(event => pollSignals.push(event.type));
  const a = initialPolls[0];
  const changedVote = await h.call("vote", a.id, a.options[1].id);
  check(changedVote.myOptionId === a.options[1].id && changedVote.totalVotes === a.totalVotes && changedVote.options[0].votes === a.options[0].votes - 1, "투표 변경은 이전 선택 취소 후 새 선택으로 이동");
  check(a.myOptionId === a.options[0].id, "이전 투표 스냅샷 보존");
  const noDuplicate = await h.call("vote", a.id, a.options[1].id); check(noDuplicate.totalVotes === changedVote.totalVotes, "같은 후보 재투표는 중복 집계하지 않음");
  const unvoted = await h.call("unvote", a.id); check(unvoted.myOptionId === null && unvoted.totalVotes === a.totalVotes - 1, "투표 취소 집계");
  check((await h.call("unvote", a.id)).totalVotes === unvoted.totalVotes, "미투표 취소는 음수 집계하지 않음");
  const unmanaged = initialPolls[1];
  check((await h.call("vote", unmanaged.id, unmanaged.options[0].id)).myOptionId === unmanaged.options[0].id, "관리 권한 없이 열린 투표 참여 가능");
  for (const [method, args] of [["addOption", [unmanaged.id, "새 후보"]], ["removeOption", [unmanaged.id, unmanaged.options[0].id]], ["closePoll", [unmanaged.id]], ["deletePoll", [unmanaged.id]]]) await h.reject(method, args, "관리 권한 없는 투표 변경 거절");
  for (const [method, args] of [["vote", ["poll-closed", "poll-closed-option-1"]], ["unvote", ["poll-closed"]], ["addOption", ["poll-closed", "새 후보"]], ["removeOption", ["poll-closed", "poll-closed-option-1"]], ["closePoll", ["poll-closed"]]]) await h.reject(method, args, "마감 투표는 투표·취소·후보편집·재마감 불가");
  await h.reject("vote", [a.id, "missing"], "없는 후보 투표 거절");
  await h.reject("vote", ["missing", "missing"], "없는 투표 거절");
  const createInput = { title: "  새 점심 투표  ", date: "2027-01-01", options: [" 후보 A ", "후보 B"] };
  const creation = h.start("createPoll", createInput); createInput.options[0] = "나중 수정"; h.flush(); let created = plain(await creation);
  check(created.title === "새 점심 투표" && created.options[0].title === "후보 A" && created.canManage && created.totalVotes === 0, "로그인 사용자 투표 생성·정리·입력 복사");
  await h.reject("removeOption", [created.id, created.options[0].id], "후보 2개 아래 삭제 거절");
  created = await h.call("addOption", created.id, "후보 C");
  check(created.options.length === 3, "관리자 후보 추가");
  created = await h.call("vote", created.id, created.options[2].id);
  created = await h.call("removeOption", created.id, created.options[2].id);
  check(created.options.length === 2 && created.myOptionId === null && created.totalVotes === 0, "선택된 후보 삭제 시 선택·집계 정리");
  await h.reject("addOption", [created.id, " 후보 A "], "중복 후보 거절");
  for (let i = 3; i <= 12; i++) created = await h.call("addOption", created.id, "후보 " + i);
  await h.reject("addOption", [created.id, "후보 13"], "후보 12개 초과 추가 거절");
  const closed = await h.call("closePoll", created.id); check(closed.closed, "관리자 투표 마감");
  check(await h.call("deletePoll", created.id), "관리자는 마감 투표 전체 삭제 가능");
  await h.reject("vote", [created.id, closed.options[0].id], "삭제된 투표의 오래된 화면 요청 거절");
  check(await h.call("deletePoll", "poll-closed"), "초기 마감 투표 삭제 허용");
  const invalidPolls = [{ title: "", date: "2026-12-10", options: ["A", "B"] }, { title: "제목", date: "2026-02-30", options: ["A", "B"] }, { title: "제목", date: "2026-12-10", options: ["A"] }, { title: "제목", date: "2026-12-10", options: Array.from({ length: 13 }, (_, index) => "후보 " + index) }, { title: "제목", date: "2026-12-10", options: ["A", " a "] }, { title: "제목", date: "2026-12-10", options: ["A", " "] }];
  const validCount = (await h.call("listPolls")).length;
  for (const input of invalidPolls) await h.reject("createPoll", [input], "잘못된 제목·날짜·후보 수·중복·빈 후보 거절");
  check((await h.call("listPolls")).length === validCount && pollSignals.length > 10 && pollSignals.every(type => type === "poll"), "실패 시 투표 목록 보존 및 변경 알림 종류 유지");
  stopPoll();

  const failures = { me: ["getMe", []], prefs: ["getPrefs", []], weather: ["getWeather", []], today: ["getToday", []], events: ["getEvents", ["2026-12-01", "2026-12-31"]], notices: ["getNotices", [5]], polls: ["listPolls", []] };
  for (const [key, [method, args]] of Object.entries(failures)) await load("?fail=" + key).reject(method, args, key + " 주소 옵션으로 한국어 오류 주입");
  for (const [method, args] of [["savePrefs", [await h.call("getPrefs")]], ["setTrip", ["staff-a", { destination: "현장" }]], ["clearTrip", ["staff-a"]], ["createPoll", [{ title: "제목", date: "2026-12-10", options: ["A", "B"] }]], ["vote", ["poll-today", "poll-today-option-2"]], ["unvote", ["poll-today"]], ["addOption", ["poll-today", "후보"]], ["removeOption", ["poll-today", "poll-today-option-3"]], ["closePoll", ["poll-today"]], ["deletePoll", ["poll-today"]]]) {
    const failing = load("?fail=" + method); const before = JSON.stringify(await failing.call("listPolls"));
    await failing.reject(method, args, method + " 개별 저장 실패 주입");
    check(JSON.stringify(await failing.call("listPolls")) === before, "실패 주입은 투표 원본을 바꾸지 않음");
    if (method === "setTrip" || method === "clearTrip") check((await failing.call("getToday")).staff[0].status === "office", "실패한 출장 요청은 직원 원본 보존");
  }
  const multiFail = load("?fail=weather,today"); await multiFail.reject("getWeather", [], "쉼표 오류 옵션 첫 항목"); await multiFail.reject("getToday", [], "쉼표 오류 옵션 둘째 항목");
  const beforeKoreaMidnight = load("", "2026-12-31T14:59:59Z"); const afterKoreaMidnight = load("", "2026-12-31T15:00:00Z");
  check((await beforeKoreaMidnight.call("getToday")).date === "2026-12-31" && (await afterKoreaMidnight.call("getToday")).date === "2027-01-01", "UTC 날짜와 다른 한국 자정·연도 경계 정확");
  check((await afterKoreaMidnight.call("listPolls"))[1].date === "2027-01-02", "한국 새해의 내일 투표 날짜 정확");
  const leap = load("", "2028-02-28T16:00:00Z"); check((await leap.call("getToday")).date === "2028-02-29", "한국 날짜 윤년 처리");
  const real = load("", "2026-12-10T03:00:00Z", true); const started = Date.now(); await real.api.getMe();
  check(Date.now() - started >= 270, "실제 타이머에서도 약 300ms 비동기 지연");
  check(!source.includes("\uFEFF") && !/(^|[^\r])\n/.test(source), "UTF-8 BOM 없음 및 CRLF 줄바꿈");
  check(!/\?\.|catch\s*\{|\bfetch\s*\(|\blocalStorage\b|\bimport\s|toISOString\(\)\.split/.test(source), "금지 문법·저장·외부 호출 없음");
  check(!/C:[\\/]Users[\\/]/i.test(source), "개인 PC 절대경로 없음");
}

run().then(() => {
  const report = { passed: true, checks: tests.length, tests, sourceSHA256: crypto.createHash("sha256").update(fs.readFileSync(sourcePath)).digest("hex"), realNetworkCalls: 0, browserStorageCalls: 0 };
  if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), JSON.stringify(report, null, 2) + "\r\n", "utf8");
  console.log(JSON.stringify({ passed: true, checks: tests.length, sourceSHA256: report.sourceSHA256, realNetworkCalls: 0, browserStorageCalls: 0 }));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
