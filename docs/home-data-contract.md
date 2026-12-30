# HomeData 규격 (홈 대시보드 데이터 계약)

> **이 문서가 규격의 원본이다.** 화면(`home-dashboard/`, 직원 납품)과 데이터(`home-data.js`, 저장소)가 이 규격만으로 맞물린다.
> 규격을 바꾸려면 이 문서를 먼저 고치고, 직원 쪽 화면과 `home-data.js` 를 같이 맞춘다. (2026-12-10 1차, 직원과 공유한 규격 그대로)
> 2026-12-12 추가(1.1.0 — 있던 것은 그대로): `getChatUnread()` · `subscribe` 의 `'chat'`. 「안 읽은 대화」 카드를 둘 수 있게 숫자만 열어 둔다(카드 화면은 홈 대시보드 담당).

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
| `getToday()` | `{ date, staff:[{ id, name, team, position, status:'office'\|'meet'\|'out'\|'trip'\|'leave', destination, returnAt, leaveType, leaveFrom, leaveTo, leaveActive, updatedByName, updatedAt, workFrom, workTo, offHours, canEdit }] }` |
| `setTrip(userId, { destination, returnAt })` | staff 한 명 |
| `clearTrip(userId)` | staff 한 명 |
| `setStatus(userId, { status:'office'\|'meet'\|'out'\|'trip', destination, returnAt })` | staff 한 명 (2026-12-24) |
| `getStatusLog(userId, date)` | `[{ id, userId, status, destination, returnAt, changedById, changedByName, changedAt }]` 최신순 (2026-12-24) |
| `getOfficeLayout()` | 자리 배치 `layout` 또는 `null` — 아래 「자리 배치」 (2026-12-24) |
| `getOfficeLayoutForEdit()` | `{ id, layout, version }` 또는 `null` — 자리배치 편집을 시작할 때 읽는 값 (2026-12-29) |
| `saveOfficeLayout({ id, version, layout })` | 자리 배치 저장(`home_manage`). 읽은 뒤 다른 사람이 먼저 저장했으면 저장하지 않고 `err.conflict === true` 로 reject (2026-12-29) |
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
| `getChatUnread()` | `{ enabled, total, mentions, rooms:[{ projectId, name, mgmtNo, unread, mentions, member, lastAuthor, lastText, lastAt, url }] }` (2026-12-12 추가) |
| `subscribe(callback)` | 해제 함수. `callback({ type:'today'\|'poll'\|'notice'\|'event'\|'weather'\|'chat' })` (`'chat'` 은 2026-12-12 추가) |

## 구현에서 정한 해석 (규격 변경 아님 — 화면이 알아 두면 좋은 것)

- **시각 값**(`updatedAt`, `returnAt`, `hourly[].time`, `createdAt`)은 ISO 8601 글자. 서버가 만든 것은 `+09:00` 이 붙는다(`new Date()` 로 읽으면 됨). 없으면 `null`.
- **getWeather 는 reject 하지 않는다.** 서비스키 없음·기상청 오류·로그인 만료는 `error` 칸(한국어)으로 오고, 받은 값이 없으면 `current: null`, `hourly: []`.
  받지 못한 개별 값은 `null`(만들어 넣지 않음). 받기에 실패했지만 6시간 안의 캐시가 있으면 그 값 + `error: '최신 날씨를 받지 못해 HH:mm 기준 정보입니다.'`.
  `current` = 초단기실황(기온·강수형태) + 초단기예보(하늘), `hourly` = 단기예보(다음 정시부터 최대 24개, `pop` = 강수확률 %). `sky` = 한국어 글자(맑음·구름많음·흐림·비·눈 …).
- **getToday**: 대상 = 연차관리와 같은 사람(직원·팀장, 재직, 연차 대상 — 관리자 계정·협력업체 제외). `leave` = 오늘이 든 승인(팀장 승인 포함) 연차·공가.
  상태값 `meet`(회의)·`out`(외근)이 2026-12-24 에 더해졌다. 휴가 시간 중 > 회의·외근·출장 > 사무실. `returnAt` 이 지나면 `office`, `returnAt` 없는 회의·외근은 바꾼 그날(한국 날짜)만. 상태를 넣은 적 없으면 `office`.
  `leaveType` = 종류 이름만(`'연차'` · `'반차'` · `'반반차'` · `'공가'`) — 시간은 붙지 않는다. 시간 단위 휴가의 시각은 `leaveFrom`·`leaveTo`(`'HH:mm'`, 종일이면 `null`), 지금 휴가 중이면 `leaveActive: true`.
  그래서 반차 시간 전에는 `status: 'office'` + `leaveFrom` 이 온다. `destination`·`returnAt` 은 회의·외근·출장일 때만 값이 있다. `position` = 직급(없으면 `''`). `canEdit` = 내부 직원이면 늘 `true`.
  `workFrom`·`workTo`(`'HH:mm'`) = 정해 둔 근무시간(직원별 `users.work_start/work_end`, 비우면 회사 기본 `app_settings.work_hours`), 지금 그 밖이면(쉬는 요일 포함) `offHours: true` — `status` 는 바뀌지 않는다(2026-12-31).
- **setTrip** 의 `returnAt`: `null` · `Date` · ISO 글자 · `'YYYY-MM-DDTHH:mm'`(한국시간) · `'HH:mm'`(오늘 한국시간)을 받는다. `destination` 은 100자까지, 비워도 된다.
- **setStatus**: 내부 직원은 누구나 다른 직원 상태를 바꾼다. `returnAt` 형식은 setTrip 과 같고 지난 시각은 거부, 출장(`trip`)은 `returnAt` 필수. 휴가는 연차관리에서만 바뀐다.
- **getStatusLog**: `date` 를 비우면 오늘. 그 직원의 근무시간 중에 바뀐 것만 남는다 — 그 밖의 시간에도 상태는 바뀐다. 접속·출근 시각은 어디에도 모으지 않는다.
- **getEvents** = 회사 일정(`company_events`, 기존 홈 달력의 「회사 일정」과 같은 표). 시간 칸이 없어 늘 `allDay: true`, `startTime`·`endTime` = `null`.
  여러 날 일정은 범위 안 **날마다 한 줄**(`id = '일정id:날짜'`), 하루 일정은 `id = '일정id'`(글자). 범위는 400일까지.
- **getNotices**: 고정 공지 먼저, 그다음 최신순. `limit` 기본 5, 최대 50.
- **listPolls**: 진행 중 + 마감 30일 안, 최근 50개(진행 중 먼저). 남의 표는 개수만 보인다(누가 무엇에 투표했는지는 없음). 계정당 한 표 — `vote` 를 다시 부르면 표가 바뀐다.
  후보는 투표당 2~20개, 같은 이름(대소문자·앞뒤 공백 무시) 불가. 마감된 투표는 다시 열 수 없다.
- **isAdminTeam / canManage / canEdit** 은 화면 표시용이다. 실제 차단은 DB(RLS·트리거)가 한다.
  isAdminTeam = 권한 키 `home_manage`(기본 관리자 + 관리팀, 시스템 → 권한 탭에서 사람·부서별로 바꿀 수 있음).
- **getChatUnread**(프로젝트 대화): `enabled:false` = 이 계정은 대화를 쓸 수 없음(공개 전 · 협력업체) — 카드를 숨기면 된다(오류 아님).
  `total` = 참여 중인 방(알림 끈 방 제외)의 안 읽은 글 + 그 밖 방의 나를 부른 글 — 왼쪽 메뉴 「프로젝트 대화」 숫자와 같은 값(같은 1분 캐시).
  `rooms` = 안 읽은 글이나 나를 부른 글이 있는 방만, 최근 글 순. `member` = 참여 중(알림 켬)이면 `unread` 를, 아니면 `mentions` 를 숫자로 보이면 된다.
  `lastText` = 마지막 글 앞부분(파일이면 「📎 파일 이름」), `url` = 그 방 주소(`chat.html#p=…`). 카드에 쓰려면 `getPrefs` 의 카드 id 를 하나 더해야 한다(화면과 같이 정할 것).
- **subscribe**: 직원 상태·연차 승인/취소(표 `home_signals`)·투표는 실시간(Supabase Realtime). 휴가 시작·끝과 복귀 시각에는 `getToday` 응답의 `nextChange` 1.5초 뒤 `today` 를 보낸다(getToday 를 한 번 부른 뒤부터).
  공지·회사 일정은 실시간이 아니다 — 날짜가 바뀔 때 `today`·`event`·`poll`,
  화면을 5분 넘게 가렸다가 다시 볼 때 다섯 가지 모두, 날씨는 30분마다 `weather` 를 보낸다. 같은 종류가 몰리면 0.25초에 한 번으로 묶는다.
  `chat` = 안 읽은 대화 숫자가 바뀌었을 때(새 글은 실시간, 읽음 처리·다른 화면에서 다시 읽은 값 포함) — `getChatUnread()` 를 다시 부르면 된다.

## 화면을 붙이는 쪽(home.html)만 쓰는 것 — 규격 밖

- `HomeDataHost.useClient(sb)` — 화면이 이미 만든 Supabase 클라이언트를 같이 쓴다.
- `HomeDataHost.buildHomeConfig(APP_CONFIG)` → `{ companyName, logoUrl, primaryColor, weatherLabel, mobileMaxWidth }`.
  `home-data.js` 를 불러오면 `window.HOME_CONFIG` 가 비어 있을 때 한 번 채운다.
- 불러오는 순서: `config.js` → `sysbar.js` → supabase-js → `home-data.js` → 화면.

## 서버 쪽(참고)

| 무엇 | 어디 |
|---|---|
| 홈 설정 | 표 `home_prefs`(본인만 읽기·쓰기) |
| 직원 상태 | 표 `staff_status`(내부 직원 누구나 읽기·쓰기, 대상 = 재직 직원) + 기록 `staff_status_log`(내부 직원 누구나 읽기, 근무시간 중 변경만 트리거가 추가) |
| 자리 배치 | 표 `office_layouts`(읽기 = 내부 직원, 쓰기 = `home_manage`, 사용 중 한 벌 `is_active`) |
| 투표 | 표 `polls` · `poll_options` · `poll_votes`(계정당 한 표, 마감 뒤 투표·후보 추가·삭제 거부) |
| 조회 함수 | `home_me()` · `home_today(p_user)` · `home_polls(p_id)` · `home_poll_create(...)` |
| 날씨 | Edge Function `weather`(캐시 표 `weather_cache`, 30분) — 키·계정 위치는 `docs/home-dashboard-keys.md` |
| 화면 쪽 설정 | `config.js` `WEATHER { label, nx, ny }`(기상청 격자) |

## 자리 배치 (`office_layouts.layout`)

`office-view.js` 가 그대로 그린다. 좌표 단위는 바닥 칸(X 가로 · Y 앞뒤 · Z 높이). 본보기 = `docs/office-view/layout.json`(직원 연결은 비어 있음).

| 칸 | 내용 |
|---|---|
| `view` | `{ width, height, scale, cy, cz, ox, oy, squeezeTo, squeeze }` 화면 변환(X 가 squeezeTo 보다 작은 쪽은 가로 squeeze 배) |
| `palette` | 색 이름 → `[윗면, 앞면]` |
| `zones` | `[{ name, color(옷 색), top(책상 색), leg, hutch }]` |
| `ops` | 바닥·벽·가구 도형 — `['box',x,y,z,w,d,h,색,순서]` · `['wallX',x,y0,y1,두께,높이,색,순서]` · `['wallY',y,x0,x1,두께,높이,색,순서]` · `['rug',[x,y,w,d],색,투명도]` · `['face',순서,[[x,y,z]…],색]` · `['circ',순서,[x,y,z],dx,dy,r,색]` |
| `rooms` | 방 이름표 `[[글자, x, y]]` |
| `meeting` | `{ name, chairs:[[x, y, 'E'\|'W']] }` 회의 중인 사람이 앉는 의자(모자라면 회의실 옆에 「외 N명」, 그 사람 자리는 빈자리 + 「회의 중」) |
| `seats` | `[{ seatId, zone, desk:[x,y,w,d], chair:[x,y] 또는 null, userId, avatar:'a'\|'b', fixed }]` — `chair` 가 없는 책상과 `fixed: true`(임원실 등)는 자리배치 메뉴에서 고를 수 없음. 앉는 방향은 책상과 의자 위치로 정함 |

## 직원 납품물(home-dashboard/) 반영 절차

1. 납품 압축을 저장소 밖 빈 폴더에 풀어 먼저 읽는다(실행하지 않음).
2. 검토: 금지 문법(`?.` 등 Babel 제약 — CLAUDE.md), 회사명·색·지역 하드코딩(→ `HOME_CONFIG`), 외부 호출(fetch·CDN·글꼴 — 허용 목록 밖 금지),
   `innerHTML`(사용자 글자를 넣는 곳), 이 문서 밖 `HomeData` 사용·`HomeDataHost` 사용, Supabase 직접 호출.
3. `home-dashboard/` 를 **통째로 교체**하고, 커밋 메시지에 납품 버전을 적는다(예: 「home-dashboard 납품 v0.3 반영」).
4. 직원 환경 없이 저장소만으로 열리고 동작하는지 확인한다(가짜 HomeData 로도 열려야 함). Claude Code 가 언제든 직접 고칠 수 있어야 한다.
