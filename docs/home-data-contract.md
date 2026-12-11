# HomeData 규격 (홈 대시보드 데이터 계약)

> **이 문서가 규격의 원본이다.** 화면(`home-dashboard/`, 직원 납품)과 데이터(`home-data.js`, 저장소)가 이 규격만으로 맞물린다.
> 규격을 바꾸려면 이 문서를 먼저 고치고, 직원 쪽 화면과 `home-data.js` 를 같이 맞춘다. (2026-12-10 1차, 직원과 공유한 규격 그대로)

## 공통

- 전역 객체 `HomeData`. **모든 함수는 Promise.** 실패하면 `Error(사용자에게 보여 줄 한국어 메시지)` 로 reject.
- 날짜는 `'YYYY-MM-DD'`(한국 날짜).

## 함수

| 함수 | 돌려주는 것 |
|---|---|
| `getMe()` | `{ id, name, team, isAdminTeam }` |
| `getPrefs()` | `{ theme:'light'\|'dark', greeting:{ title, subtitle }, cards:[{ id:'greeting'\|'weather'\|'today'\|'calendar'\|'notice'\|'poll', order, width:'half'\|'full', height:'compact'\|'normal'\|'tall', hidden }] }` (저장된 것이 없으면 기본값) |
| `savePrefs(prefs)` | `prefs` |
| `getWeather()` | `{ label, updatedAt, current:{ temp, sky, icon }, hourly:[{ time, temp, sky, icon, pop }], error }` — icon: `'clear'\|'partly'\|'cloudy'\|'rain'\|'snow'\|'sleet'\|'shower'` |
| `getToday()` | `{ date, staff:[{ id, name, team, status:'office'\|'trip'\|'leave', destination, returnAt, leaveType, leaveFrom, leaveTo, leaveActive, updatedByName, updatedAt, canEdit }] }` |
| `setTrip(userId, { destination, returnAt })` | staff 한 명 |
| `clearTrip(userId)` | staff 한 명 |
| `getEvents(fromDate, toDate)` | `[{ id, title, date, startTime, endTime, allDay }]` (날짜 `'YYYY-MM-DD'`) |
| `getNotices(limit)` | `[{ id, title, createdAt, authorName }]` |
| `listPolls()` | `[{ id, title, date, closed, createdByName, canManage, totalVotes, myOptionId, options:[{ id, title, votes }] }]` |
| `createPoll({ title, date, options:[문자열] })` | poll |
| `vote(pollId, optionId)` | poll |
| `unvote(pollId)` | poll |
| `addOption(pollId, title)` | poll |
| `removeOption(pollId, optionId)` | poll |
| `closePoll(pollId)` | poll |
| `deletePoll(pollId)` | `true` |
| `subscribe(callback)` | 해제 함수. `callback({ type:'today'\|'poll'\|'notice'\|'event'\|'weather' })` |

## 구현에서 정한 해석 (규격 변경 아님 — 화면이 알아 두면 좋은 것)

- **시각 값**(`updatedAt`, `returnAt`, `hourly[].time`, `createdAt`)은 ISO 8601 글자. 서버가 만든 것은 `+09:00` 이 붙는다(`new Date()` 로 읽으면 됨). 없으면 `null`.
- **getWeather 는 reject 하지 않는다.** 서비스키 없음·기상청 오류·로그인 만료는 `error` 칸(한국어)으로 오고, 받은 값이 없으면 `current: null`, `hourly: []`.
  받지 못한 개별 값은 `null`(만들어 넣지 않음). 받기에 실패했지만 6시간 안의 캐시가 있으면 그 값 + `error: '최신 날씨를 받지 못해 HH:mm 기준 정보입니다.'`.
  `current` = 초단기실황(기온·강수형태) + 초단기예보(하늘), `hourly` = 단기예보(다음 정시부터 최대 24개, `pop` = 강수확률 %). `sky` = 한국어 글자(맑음·구름많음·흐림·비·눈 …).
- **getToday**: 대상 = 연차관리와 같은 사람(직원·팀장, 재직, 연차 대상 — 관리자 계정·협력업체 제외).
  연차 = 오늘이 든 **승인**(`approved`) · **팀장 승인**(`manager_approved`, 최종 승인 대기) · **취소 요청 중**(`cancel_pending`) 연차·공가 — 대기·반려·취소는 빼고 본다.
  **종일 연차** = 하루 종일 `leave`. **시간 단위(반차·반반차 — 신청 때 입력한 시작·끝 시각)** = 지금(한국시간)이 그 시각 안일 때만 `leave`(끝 시각은 포함 안 함), 밖이면 원래 상태(출장 중이면 `trip`, 아니면 `office`).
  우선순위 휴가 시간 중 > 출장 > 사무실. 출장의 `returnAt` 이 지나면 `office`. 판정은 DB 함수 `home_today` 한 곳(화면·home-data.js 는 계산하지 않음).
  `leaveType` = **종류 이름만** — `'연차'`(종일) · `'반차'`(연차 0.5일) · `'반반차'`(연차 0.25일) · `'공가'`. 오늘 연차가 있으면(시간 밖이어도) 값이 있고, 없으면 `null`.
  **시각은 `leaveType` 에 넣지 않는다**(2026-12-11~, 이전엔 `'연차 09:00~13:00'`) — `leaveFrom`·`leaveTo` 로만.
  `leaveFrom`·`leaveTo` = 시간 단위 연차의 시각 `'HH:mm'`(지금 시각 안인 것 → 없으면 다음 것 → 없으면 마지막에 끝난 것), 종일 연차·연차 없음이면 `null`.
  `leaveActive` = 지금 휴가 시간 안인지(종일 연차면 `true`, 연차 없음 `false`). 시각 없이 저장된 예전(2026-05 이전) 반차는 종일로 본다.
  `destination`·`returnAt` 은 출장일 때만 값이 있다. `canEdit` = 본인이거나 관리 권한(`home_manage`).
- **setTrip** 의 `returnAt`: `null` · `Date` · ISO 글자 · `'YYYY-MM-DDTHH:mm'`(한국시간) · `'HH:mm'`(오늘 한국시간)을 받는다. `destination` 은 100자까지, 비워도 된다.
- **getEvents** = 회사 일정(`company_events`, 기존 홈 달력의 「회사 일정」과 같은 표). 시간 칸이 없어 늘 `allDay: true`, `startTime`·`endTime` = `null`.
  여러 날 일정은 범위 안 **날마다 한 줄**(`id = '일정id:날짜'`), 하루 일정은 `id = '일정id'`(글자). 범위는 400일까지.
- **getNotices**: 고정 공지 먼저, 그다음 최신순. `limit` 기본 5, 최대 50.
- **listPolls**: 진행 중 + 마감 30일 안, 최근 50개(진행 중 먼저). 남의 표는 개수만 보인다(누가 무엇에 투표했는지는 없음). 계정당 한 표 — `vote` 를 다시 부르면 표가 바뀐다.
  후보는 투표당 2~20개, 같은 이름(대소문자·앞뒤 공백 무시) 불가. 마감된 투표는 다시 열 수 없다.
- **isAdminTeam / canManage / canEdit** 은 화면 표시용이다. 실제 차단은 DB(RLS·트리거)가 한다.
  isAdminTeam = 권한 키 `home_manage`(기본 관리자 + 관리팀, 시스템 → 권한 탭에서 사람·부서별로 바꿀 수 있음).
- **subscribe**: 출장 상태·투표는 실시간(Supabase Realtime). 오늘이 든 연차가 승인·취소되면 `today`(신호 표 `home_signals` — 연차 내용은 오지 않음).
  `getToday` 를 한 번 부른 뒤로는 오늘 남은 가장 가까운 휴가 시작·끝 · 출장 복귀 · 자정에 `today`(그 시각 약 1.5초 뒤 — 받으면 `getToday` 를 다시 부를 것).
  공지·회사 일정은 실시간이 아니다 — 날짜가 바뀔 때 `today`·`event`·`poll`,
  화면을 5분 넘게 가렸다가 다시 볼 때 다섯 가지 모두, 날씨는 30분마다 `weather` 를 보낸다. 같은 종류가 몰리면 0.25초에 한 번으로 묶는다.

## 화면을 붙이는 쪽(home.html)만 쓰는 것 — 규격 밖

- `HomeDataHost.useClient(sb)` — 화면이 이미 만든 Supabase 클라이언트를 같이 쓴다.
- `HomeDataHost.buildHomeConfig(APP_CONFIG)` → `{ companyName, logoUrl, primaryColor, weatherLabel, mobileMaxWidth }`.
  `home-data.js` 를 불러오면 `window.HOME_CONFIG` 가 비어 있을 때 한 번 채운다.
- 불러오는 순서: `config.js` → `sysbar.js` → supabase-js → `home-data.js` → 화면.

## 서버 쪽(참고)

| 무엇 | 어디 |
|---|---|
| 홈 설정 | 표 `home_prefs`(본인만 읽기·쓰기) |
| 출장 상태 | 표 `staff_status`(직원 전원 읽기, 쓰기 = 본인 또는 `home_manage`) + 기록 `staff_status_log`(추가만) |
| 연차 변경 신호 | 표 `home_signals`(직원 읽기만, `leave_requests` 트리거 `leave_requests_home_signal` 이 올림, Realtime) |
| 투표 | 표 `polls` · `poll_options` · `poll_votes`(계정당 한 표, 마감 뒤 투표·후보 추가·삭제 거부) |
| 조회 함수 | `home_me()` · `home_today(p_user)`(판정 본문 `home_today_at(p_user, p_now)` — 직원 직접 호출 불가, 맨 위 `nextChange`) · `home_polls(p_id)` · `home_poll_create(...)` |
| 날씨 | Edge Function `weather`(캐시 표 `weather_cache`, 30분) — 키·계정 위치는 `docs/home-dashboard-keys.md` |
| 화면 쪽 설정 | `config.js` `WEATHER { label, nx, ny }`(기상청 격자) |

## 직원 납품물(home-dashboard/) 반영 절차

2026-12-11 부터 절차 파일로 한다: `/home-dashboard-import`(`.claude/commands/home-dashboard-import.md` — 찾기·보관·검사·작업 폴더 반영·미리보기, 커밋 없음)
→ 실장 확인 → `/home-dashboard-commit` 또는 「커밋해」(`.claude/commands/home-dashboard-commit.md`). 검사 = `scripts/check-home-dashboard.mjs`, 미리보기 = `scripts/preview.mjs`,
반영 기록 = `docs/home-dashboard-imports.md`. 운영 화면은 `home-dashboard/` 의 `dashboard.jsx`·`dashboard.css`(·`assets/`)만 불러오고, 가짜 HomeData·시험 파일은 `home-dashboard/dev/`.
