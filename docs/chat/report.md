# 프로젝트 대화 1차 — 작업 보고 (2026-12-12)

> 작업지시서 「프로젝트 대화 — 공정관리 용역마다 대화방 + NAS 파일 공유」(2026-12-12 확정). 승우 결정: 1번 A · 2번 (나) · 4번 둘 다 3.0.0.
> 이 세션 = 클라우드 컨테이너(사무실 PC·NAS·데스크탑 앱 소스 없음) → **DB · 알림 함수 · 웹 화면**까지. 데스크탑 앱과 3.0.0 묶음 배포는 사무실 PC 세션이 이어받는다.

## 결과 한 줄

DB(운영 적용 · 시험 41/41 · 계정 19개 권한 결과 적용 전후 같음) · 알림 함수 `chat-push`(배포) · 웹 화면(숨긴 채 · 화면 시험 64/64)을 마치고 작업 브랜치 `claude/beautiful-volta-l4zdje` 에 올렸다. 첨부·열기·트레이는 [`desktop-contract.md`](desktop-contract.md) 대로 앱 3.0.0 에서 붙인다. **직원에게는 아직 아무것도 보이지 않고 알림도 나가지 않는다.**

## 자율 판단 기록

| # | 정한 것 | 이유 | 뒤집는 법 |
|---|---|---|---|
| 1 | **공개 전까지 숨김** = 웹 config `CHAT.ENABLED: false`(메뉴·탭·숫자 없음, 대화 함수 호출 0번 — 시험 C) + DB `app_settings.chat.push = false`(알림 요청을 만들지 않음) | 작업지시서 「3.0.0 공개 시점에 메뉴를 연다, 방식은 판단」. 공개 = 설정 두 개만 바꾸면 됨 | 공개 순서 아래 |
| 2 | 관리자는 공개 전에도 `chat.html` 주소로 **미리보기**(위에 「공개 전 미리보기(관리자만)」 띠, 메뉴는 그 화면에서만) | 공개 전 실제 화면 확인용. 직원 화면에는 없음 | config `CHAT` 에서 관리자 판정(`chatPreview`)을 끄면 됨 |
| 3 | **시스템 소식은 지금부터 운영에서 쌓인다**(상태·PM·참여인원·주요공정·주간보고 공정률·계약·서류·기한) | 공개 날 방마다 용역 타임라인이 이미 있게. 알림은 안 나감(시스템 소식은 원래 알림 없음 + push 꺼짐) | 소식 트리거 6개를 끔: `alter table public.projects disable trigger chat_projects_sys;` · `project_members … chat_members_sys` · `project_events … chat_events_sys` · `weekly_reports … chat_weekly_sys` · `change_logs … chat_changelog_sys` · `doc_issue_logs … chat_docs_sys` (켜기 = enable) |
| 4 | 자동 추가 역할 **'chat'(「대화 참여」)** — `my_project_ids()` · `my_project_peer_ids()` 에서 제외 → 「내 프로젝트」·주간보고 입력·프로젝트 수정 단추가 생기지 않음. 협력업체에게는 'chat' 행을 보이지 않음. 수금관리 기여율 입력·주간보고 담당자 묶음에서도 제외 | 승우 결정 (나). 0번 확인: 참여인원은 접근 권한에도 쓰임 | 03_rollback.sql(대화 0건일 때만 — 아래 「되돌리기」) |
| 5 | 대화 참여자를 참여인원 배정(서포트)으로 다시 넣거나 PM 으로 지정하면 **그 행의 역할을 바꾼다**(행을 하나 더 만들지 않음) | 같은 사람이 두 줄로 보이지 않게 | project.html `addMemberRow` · `ensurePmMember` |
| 6 | 「방 나가기」 = 알림만 끔(`chat_mutes`), 참여인원에서는 빼지 않음 | 작업지시서 결정 3 — 0번 확인 결과 참여인원은 공정관리 권한·표시에도 쓰여 빼면 업무가 바뀜 | — |
| 7 | **트레이 아이콘 숫자는 연차 결재 숫자 그대로**, 대화는 트레이 알림(풍선)만 | 결재 알림이 대화 숫자에 묻히지 않게. 왼쪽 메뉴·휴대폰 상단 막대에는 대화 숫자도 보임 | sysbar.js `_deskTick` 에서 badge 에 대화 수를 더하면 됨 |
| 8 | 시스템 소식에 **금액을 넣지 않음**(계약 소식은 「계약 등록·변경계약」 종류와 기간만) | 대화방은 전 직원 공개, 금액은 수금관리 권한 정보 | — |
| 9 | 알림 미리보기(`CHAT.PUSH_PREVIEW: true`) — 휴대폰·트레이 알림에 글 앞부분(최대 120자)이 보임 | 카톡처럼 알림만 보고 판단할 수 있게 | config `PUSH_PREVIEW: false` = 「○○ 님의 새 메시지」만(승우 확인 필요 ②) |
| 10 | 대화 화면 코드(chat-ui.js)는 **Babel 없이** `React.createElement` | 대화 화면과 공정관리 상세 「대화」 탭이 같은 코드를 쓰고, 브라우저 변환 시간이 없음 | — |
| 11 | 이름·계정 상태를 돌려주는 내부 함수 2개는 화면에서 부를 수 없게 실행 권한을 회수(트리거·함수 안에서만) — 시험 T14 3건 추가 | 설계 검토 중 더 좁힐 수 있는 곳 | — |
| 12 | 운영 적용 = MCP `execute_sql` 로 DO 블록 하나(한 트랜잭션). 첫 요청은 승인 창 시간 초과 → 적용 안 된 것을 확인한 뒤 다시 요청(승우 「요청해」) | 일부만 적용되는 일이 없게 | 03_rollback.sql |
| 13 | 3.0.0 묶음은 이 세션에서 못 함(`release/3.0.0-home` 이 GitHub 에 없음) → `APP_VERSION` 은 2.42.0 그대로, 버전 기록 줄은 3.0.0 때 | 이 세션은 작업 브랜치에만 푸시 | — |
| 14 | 읽음 처리 = 그 방 화면이 보이고 맨 아래를 볼 때만(0.6초 뒤). 실시간 연결은 화면이 보일 때만, 안 되면 60초마다 다시 읽음 | 무료 요금제 서버 부담(2.21.1 진단) · 안 본 글을 읽음으로 치지 않게 | config `POLL_SECONDS` |
| 15 | 준공사진은 DB 에 저장 기록이 없어 **화면이 저장할 때** `chat_note_photo` 를 부름(같은 용역·같은 날 한 줄) | 결정 6의 서류 소식 3종 중 준공사진만 DB 기록이 없음 | docs.html 한 줄 |
| 16 | 시험 중 고친 것: 멘션을 고른 직후 빠르게 치면 글자 순서가 뒤섞임 → 글자 위치를 그리기 직후에 놓음 · 휴대폰 입력칸 안내 글 짧게 | 화면 시험에서 발견 | — |

## 승우 확인 필요

① **배포 후 화면 확인(채팅 Claude — 작업지시서 6번)**
- 관보ERP 3.0.0 에서 실제 용역 방에 파일 하나 첨부 → NAS `{용역 폴더}\주고받은 파일\{오늘}\` 에 들어갔는지, 다른 PC 에서 링크 [열기]로 ND갈피가 그 파일을 고른 채 열리는지
- 휴대폰 앱 알림(새 글 · 멘션) → 누르면 그 방이 열리는지
- 처음 들어갈 때 공지 안내가 한 번만 뜨는지(확인 뒤 다른 PC·휴대폰에서도 다시 안 뜸 — 계정에 저장)
- 왼쪽 메뉴 「프로젝트 대화」 숫자 · 공정관리 「내 프로젝트」 카드 💬 숫자 · 상세 「대화」 탭

② **알림 미리보기** — 휴대폰 잠금 화면·트레이에 글 앞부분이 보이게 둘지(권장: 보이게 — 카톡과 같음). 끄려면 config `CHAT.PUSH_PREVIEW: false`.

③ **공개(직원 알림 시작)** — 아래 공개 순서 5번에서 직원 휴대폰·PC 로 알림이 나가기 시작한다(멈춤 조건 2). 3.0.0 공개 승인과 함께 정하면 된다.

④ **사무실 PC 세션이 할 일** — 데스크탑 앱 명령(`desktop-contract.md`), 앱 설정 NAS 뿌리 경로, 이 브랜치를 `release/3.0.0-home` 에 합치기(충돌 = `sysbar.js?v=` 17개 화면 · sysbar.js · config.js · project.html).

## 검토 반영 사항(작업지시서 대비)

- 참여인원 자동 추가 = 역할 'chat'(대화 참여) — 권한이 따라 넓어지지 않게(승우 결정 (나)).
- 앱 명령은 웹이 주는 경로를 믿지 않는다: 원본은 앱이 직접 받은 것만, 저장 위치는 앱이 관리번호와 설정으로 계산, 열기·가져오기는 NAS 뿌리 아래만, 파일은 실행하지 않음.
- 글 4,000자 상한, 첨부 한 번에 50개, 멘션 대상은 활성 직원만(본인 제외), 시스템 소식은 트리거만 씀(화면에서 직접 못 씀).
- 수정·삭제한 글의 원래 내용은 기록 표(`chat_message_logs`)에 남김 — 회사 업무 기록이므로(보기 = 관리자). 관리자는 남의 글도 지울 수 있음(「삭제된 메시지입니다」로 남음).
- 알림 대상에서 쓴 사람 본인·퇴사·비활성·협력업체 제외. 방을 나간 사람은 일반 글 알림만 빠지고 나를 부른 글은 알림. 시스템 소식은 알림 없음.
- 홈 대시보드: 카드 화면 없이 `HomeData.getChatUnread()` · `subscribe` 종류 `'chat'` 만 열어 둠(home-data.js 1.1.0, 규격 `docs/home-data-contract.md`).

## 0번 확인 결과

| 항목 | 확인한 것 | 결론 |
|---|---|---|
| PM · 참여인원 | `projects.pm_id`, `project_members`(role pm · support · contractor). 참여인원은 `my_project_ids()` 로 「내 프로젝트」·주간보고 입력·프로젝트 수정 단추에 쓰이고, 협력업체(기술지원 계정) 배정도 같은 표 | 자동 추가를 그대로 하면 권한이 넓어짐 → 역할 'chat' 으로 분리(결정 (나)). 기여도(업무관리 「내 용역」)는 `pm_id`·기여도 표만 써서 영향 없음, 수금관리 기여율 입력 목록은 'chat' 제외로 맞춤 |
| NAS 용역 폴더 규칙 | `nas-auto-save-work-order.md` 는 저장소에 없고 웹 쪽 구현 없음 | 앱 3.0.0 이 같은 규칙(`{연도}\{관리번호}_{용역명}`)으로 찾고 없으면 만듦. 규칙은 앱 안 한 곳에 두고 NAS 자동 저장도 같이 씀(desktop-contract §2) |
| 알림 구조 | 연차 알림 = `push_subscriptions` + 트리거 → pg_net → Edge Function(Vault 토큰) · 트레이 = 웹 `_deskTick` → `desk_notify` | 같은 길로 종류만 추가: Edge Function `chat-push`(Vault 값 그대로, 새 비밀값 없음), 트레이는 같은 `desk_notify` 에 path `chat.html#p=…` |
| 앱 명령 통로 | `window.__TAURI__.core.invoke` — 원격 웹이 부를 수 있는 명령 4개 | 2개 추가 규격(`desk_chat_attach` · `desk_chat_open`) + `desk_config.features` |
| Realtime | 사용 가능(무료 한도 동시 연결 200 · 월 메시지 200만). 기존 발행 = 홈 대시보드 표 4개 | `chat_messages` 추가(RLS 그대로 — 직원만 받음). 직원 수로 한도 충분 |
| 3.0.0 홈 작업 | `release/3.0.0-home` 브랜치가 원격에 없음(사무실 PC 에만) | 이 세션은 작업 브랜치에 따로, 묶기는 사무실 세션 |

## 무엇을 만들었나

**DB**(`sql/02_apply.sql` — 운영 적용 완료, 스냅샷 `01` · 되돌리기 `03` · 시험 `04`)
- 표: `chat_messages`(글 · 파일 · 시스템 소식, 답장 · 멘션 · 첨부(NAS 경로) · 수정 시각 · 삭제 표시) · `chat_reads`(읽은 시각) · `chat_mutes`(방 나가기) · `chat_prefs`(공지 확인) · `chat_message_logs`(수정·삭제 전 내용).
- 방 = 공정관리 용역 하나(방 표 없음 — 용역이 있으면 방이 있음, 새 용역도 자동).
- RLS: 읽기·쓰기 = 활성 직원(협력업체·비활성 불가), 수정·삭제 = 함수로 본인(삭제는 관리자도). 쓴 사람·이름·시각은 저장 트리거가 채움.
- 함수: `chat_room_list()` · `chat_unread_counts()`(왼쪽 메뉴·홈·공정관리 공용) · `chat_mark_read` · `chat_set_mute` · `chat_notice_ack` · `chat_edit` · `chat_delete` · `chat_note_photo`.
- 시스템 소식 트리거 6개 + 예약 `chat-due`(매일 08:07 KST, 진행중 용역 준공일 D-7·D-1).
- 알림 트리거 → `chat-push`(설정 push 가 true 일 때만).

**알림 함수** `supabase/functions/chat-push/`(버전 1, verify_jwt false = 연차 알림과 같은 방식 — Vault 토큰 확인)

| 확인 | 결과 |
|---|---|
| 배포본 소스 = 저장소 소스 | 같음 |
| 토큰 없이 POST | 401 |
| 틀린 토큰 | 401 |
| GET | 405 |
| 연차 알림 `leave-push` | 바뀌지 않음 |
| OPTIONS(사전 요청) | 이 환경에서 보낼 수단이 없어 확인 못 함 — 브라우저가 부르는 함수가 아니라(DB 가 부름) 영향 없음 |

**웹**(작업 브랜치, 숨긴 상태)
- `chat.html`(새 화면) — 왼쪽 방 목록(「내 방」·「전체」, 찾기, 안 읽은 숫자 · @멘션), 오른쪽 대화. 휴대폰은 목록 → 방. 주소 `chat.html#p=<용역 id>`(알림이 여는 주소).
- `chat-ui.js`(새 공용 부품 `ChatUI`) — 대화방(글 · @멘션 자동 완성 · 답장 · 본인 글 수정·삭제 · 방 안 찾기 · 날짜 구분선 · 시스템 소식 회색 줄 · 「여기부터 안 읽은 글」 · 이전 대화 더 보기 · 참여자 · 방 나가기), 첫 공지, 실시간, 데스크탑 앱 다리(첨부 · 열기 · 끌어다 놓기 · 진행 표시).
- `sysbar.js` — 메뉴 「프로젝트 대화」 + 숫자(연차 결재 숫자와 같은 1분 캐시), 휴대폰 상단 막대 숫자, 데스크탑 트레이 알림, `Sysbar.chat*` 함수, `syncAppSettings` 가 `app_settings.chat` 동기화.
- `project.html` — 상세 창 「📋 상세 / 💬 대화」 탭, 「내 프로젝트」·「전체 용역」 목록 💬 숫자, 참여인원 「대화 참여」 표시, 'chat' 역할 처리(주간보고 입력·담당자 묶음 제외, 배정 때 역할 바꾸기).
- `admin-perf.html` 기여율 입력 목록 'chat' 제외 · `docs.html` 준공사진 저장 소식 · `home-data.js` 1.1.0 · `sw.js` 화면 사본에 chat.html · `config.js` `CHAT`.
- `sysbar.js?v=2026121201`(17개 화면).

## 시험

- DB: [`test/db_test_result.md`](test/db_test_result.md) — 운영 41/41(시험용 DB 41/41), 계정 19개 × 접근 결과 적용 전 = 후, 되돌리기 왕복 확인, 시험 뒤 남은 것 0.
- 화면: [`test/ui_test_result.md`](test/ui_test_result.md) — 64/64(직원 웹 · 데스크탑 앱(가짜) · 공개 전 · 협력업체 · 휴대폰 390 · 공정관리, 자바스크립트 오류 0).
- 문법: 바꾼 화면의 스크립트 전부 Babel(preset-react + env) 변환 통과, js 파일 `node --check` 통과.
- 운영 상태(2026-12-12 마지막 확인): 대화 0건 · 「대화 참여」 0행 · 설정 enabled false · push false · 예약 켜짐.
- **못 한 것**: 데스크탑 앱 실제 명령 · NAS 복사 · 실제 휴대폰 알림(공개 전이라 push 꺼짐) — 사무실 세션과 배포 후 확인(위 ①④).

## 공개 순서(3.0.0)

1. (사무실 세션) 이 브랜치를 `release/3.0.0-home` 에 합친다. 충돌 날 곳 = 17개 화면의 `sysbar.js?v=` · sysbar.js · config.js · project.html.
2. 같은 커밋에서 config `CHAT.ENABLED: true`, sysbar.js `APP_VERSION` 3.0.0 + 버전 기록 줄, `?v=` 올림.
3. 데스크탑 앱 3.0.0(`desktop-contract.md`, 앱 설정 `chat.nasRoot`).
4. main 반영(실장 확인 뒤 — CLAUDE.md 「release/3.0.0-home」 규칙).
5. 관리자가 직원관리 화면을 한 번 열면 `app_settings.chat` 이 enabled · push true 로 바뀐다(`Sysbar.syncAppSettings`). **이때부터 직원에게 알림이 나간다.**
   화면을 열지 않고 바로 켜려면: `update public.app_settings set chat = chat || '{"enabled": true, "push": true}'::jsonb where id = 1;`
6. 확인 = 「승우 확인 필요」 ①.

## 되돌리기

- **공개 전**: 이 브랜치를 합치지 않으면 화면은 그대로. DB 는 `sql/03_rollback.sql`(바뀐 기존 객체 4개를 스냅샷 모양으로 되돌림 — 시험으로 확인). 단, 대화 표를 지우므로 **대화·소식이 쌓인 뒤에는 데이터 삭제 = 멈춤 조건**(승우 결정 필요).
- **공개 후 끄기**(기록은 남김): config `CHAT.ENABLED: false` 배포 + `update public.app_settings set chat = chat || '{"enabled": false, "push": false}'::jsonb where id = 1;` → 메뉴·알림 꺼짐.
- 시스템 소식만 끄기: 자율 판단 3번의 트리거 6개 disable.

## 파일

- `docs/chat/sql/01_snapshot.sql` · `02_apply.sql` · `03_rollback.sql` · `04_test.sql`
- `docs/chat/test/db_test_result.md` · `ui_test_result.md` · `run.js` · `fake-sb.js`
- `docs/chat/desktop-contract.md` · `docs/chat/report.md`(이 문서)
- `supabase/functions/chat-push/index.ts` · `webpush.ts`
- `chat.html` · `chat-ui.js` · `sysbar.js` · `config.js` · `project.html` · `admin-perf.html` · `docs.html` · `home-data.js` · `docs/home-data-contract.md` · `sw.js` · `_config.yml` · 화면 17개 `?v=`
- 백업(저장소 밖으로 내보내지 않음 — `backup/`): config · sysbar · project · admin-perf · docs · home-data · sw · CLAUDE `_20261212`
