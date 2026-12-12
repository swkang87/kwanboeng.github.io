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
| `getToday()` | `{ date, staff:[{ id, name, team, status:'office'\|'trip'\|'leave', destination, returnAt, leaveType, updatedByName, updatedAt, canEdit }] }` |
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
| `getChatUnread()` | `{ enabled, total, mentions, rooms:[{ projectId, name, mgmtNo, unread, mentions, member, lastAuthor, lastText, lastAt, url }] }` (2026-12-12 추가) |
| `subscribe(callback)` | 해제 함수. `callback({ type:'today'\|'poll'\|'notice'\|'event'\|'weather'\|'chat' })` (`'chat'` 은 2026-12-12 추가) |

## 구현에서 정한 해석 (규격 변경 아님 — 화면이 알아 두면 좋은 것)

- **시각 값**(`updatedAt`, `returnAt`, `hourly[].time`, `createdAt`)은 ISO 8601 글자. 서버가 만든 것은 `+09:00` 이 붙는다(`new Date()` 로 읽으면 됨). 없으면 `null`.
- **getWeather 는 reject 하지 않는다.** 서비스키 없음·기상청 오류·로그인 만료는 `error` 칸(한국어)으로 오고, 받은 값이 없으면 `current: null`, `hourly: []`.
  받지 못한 개별 값은 `null`(만들어 넣지 않음). 받기에 실패했지만 6시간 안의 캐시가 있으면 그 값 + `error: '최신 날씨를 받지 못해 HH:mm 기준 정보입니다.'`.
  `current` = 초단기실황(기온·강수형태) + 초단기예보(하늘), `hourly` = 단기예보(다음 정시부터 최대 24개, `pop` = 강수확률 %). `sky` = 한국어 글자(맑음·구름많음·흐림·비·눈 …).
- **getToday**: 대상 = 연차관리와 같은 사람(직원·팀장, 재직, 연차 대상 — 관리자 계정·협력업체 제외). `leave` = 오늘이 든 승인(팀장 승인 포함) 연차·공가.
  연차가 출장보다 앞선다. 출장의 `returnAt` 이 지나면 `office` 로 보인다. `leaveType` = `'연차'` · `'공가'`, 시간 단위면 `'연차 09:00~13:00'`.
  `destination`·`returnAt` 은 출장일 때만 값이 있다. `canEdit` = 본인이거나 관리 권한(`home_manage`).
- **setTrip** 의 `returnAt`: `null` · `Date` · ISO 글자 · `'YYYY-MM-DDTHH:mm'`(한국시간) · `'HH:mm'`(오늘 한국시간)을 받는다. `destination` 은 100자까지, 비워도 된다.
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
- **subscribe**: 출장 상태·투표는 실시간(Supabase Realtime). 공지·회사 일정·연차는 실시간이 아니다 — 날짜가 바뀔 때 `today`·`event`·`poll`,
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
| 출장 상태 | 표 `staff_status`(직원 전원 읽기, 쓰기 = 본인 또는 `home_manage`) + 기록 `staff_status_log`(추가만) |
| 투표 | 표 `polls` · `poll_options` · `poll_votes`(계정당 한 표, 마감 뒤 투표·후보 추가·삭제 거부) |
| 조회 함수 | `home_me()` · `home_today(p_user)` · `home_polls(p_id)` · `home_poll_create(...)` |
| 날씨 | Edge Function `weather`(캐시 표 `weather_cache`, 30분) — 키·계정 위치는 `docs/home-dashboard-keys.md` |
| 화면 쪽 설정 | `config.js` `WEATHER { label, nx, ny }`(기상청 격자) |

## 직원 납품물(home-dashboard/) 반영 절차

1. 납품 압축을 저장소 밖 빈 폴더에 풀어 먼저 읽는다(실행하지 않음).
2. 검토: 금지 문법(`?.` 등 Babel 제약 — CLAUDE.md), 회사명·색·지역 하드코딩(→ `HOME_CONFIG`), 외부 호출(fetch·CDN·글꼴 — 허용 목록 밖 금지),
   `innerHTML`(사용자 글자를 넣는 곳), 이 문서 밖 `HomeData` 사용·`HomeDataHost` 사용, Supabase 직접 호출.
3. `home-dashboard/` 를 **통째로 교체**하고, 커밋 메시지에 납품 버전을 적는다(예: 「home-dashboard 납품 v0.3 반영」).
4. 직원 환경 없이 저장소만으로 열리고 동작하는지 확인한다(가짜 HomeData 로도 열려야 함). Claude Code 가 언제든 직접 고칠 수 있어야 한다.
