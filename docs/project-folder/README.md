# 용역 폴더 이름 규칙 (2026-12-29, 화면 v2.56.0)

## 규칙
- 폴더 이름 = `{관리번호}_{발주처약칭}_{용역명 앞 40자}` — 예: `27-201_○○군_○○ 도로 기본조사`
- 약칭이 비면 `{관리번호}_{용역명}`. 관리번호가 없으면 폴더를 만들지 않는다(함수가 NULL).
- 폴더에 못 쓰는 글자(`\ / : * ? " < > |`)·제어 문자·밑줄은 공백으로, 연속 공백은 하나로, 끝의 공백·점은 뺀다.
- **찾기 = `{관리번호}_` 로 시작하는 폴더.** 약칭·용역명을 나중에 고쳐도 기존 폴더를 그대로 쓰고, 이름을 바꾸거나 새로 만들지 않는다.
- 연도 폴더 = 관리번호 앞 두 자리(26-201 → 2026).

## 이름은 한 곳에서만 만든다
| 쓰는 곳 | 부르는 것 |
|---|---|
| 서버(NAS 자동 저장의 Edge Function 등, service_role) | `project_folder_name(관리번호, 약칭, 용역명)` |
| 화면(로그인한 내부 직원) | `project_folder_names([{k, no, short, name}])` → `[{k, folder}]` |
| 데스크탑 앱 | 웹이 받은 이름을 `folderName` 으로 넘겨받음. 폴더를 **새로 만들 때만** 씀 |

구분자·용역명 길이 = config.js `PROJECT_FOLDER`(`SEP`·`NAME_MAX`) → 관리자가 직원관리 화면을 열면 `app_settings.project_folder` 로 복사.

## 아직 옛 규칙(`{관리번호}_{용역명}`)인 곳 — 그 기능을 붙일 때 고칠 것
- NAS 자동 저장: 아직 없음. 만들 때 `project_folder_name` 을 쓴다.
- 프로젝트 대화(브랜치 `claude/beautiful-volta-l4zdje`, main 에 없음):
  - `docs/chat/desktop-contract.md` 44·49·50·51행 — 폴더 규칙, `projectName` 대신 `folderName` 으로 만들기
  - `chat-ui.js` 861행 `desk.attach({...})` — `folderName` 추가(대화방을 열 때 미리 받아 둠)
  - 데스크탑 앱 소스(저장소 밖)의 폴더 만들기 — 클라우드에서는 확인하지 못함

## DB · 시험
`db/01_snapshot` → `02_apply` → `04_test`(전부 되돌림), 되돌리기 `03_rollback`(화면을 먼저 이전 판으로). 화면 = `test/ui_test.mjs`.

## 납품할 때
- [ ] `db/02_apply.sql` 적용(새 칸 2 · 함수 5 · 트리거 2) · config.js `PROJECT_FOLDER`
- [ ] 관리자가 직원관리 화면을 한 번 열어 설정 복사
