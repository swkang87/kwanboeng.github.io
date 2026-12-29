납품 폴더: `\\KWANBONAS\작업중\ERP납품\home-dashboard\`  ← 납품 위치는 이 줄 한 곳에만 둔다(바뀌면 여기만 고침)

# /home-dashboard-import — 직원 납품 home-dashboard 반영(커밋 없음)

직원(화면 담당)이 납품한 홈 화면 모듈을 저장소 작업 폴더에 반영하고, 미리보기 서버를 켠 채 실장 확인을 기다린다.
**커밋·푸시하지 않는다.** 커밋은 실장이 미리보기를 본 뒤 「커밋해」 또는 `/home-dashboard-commit` 일 때만.
막히면 묻지 말고 추천안으로 진행하고 보고서 「자율 판단 기록」에 적는다(CLAUDE.md 멈춤 조건은 그대로).
규격 원본 = `docs/home-data-contract.md`, 반영 기록 = `docs/home-dashboard-imports.md`.

## 1. 새 납품 찾기
- 위 납품 폴더에서 `home-dashboard_v*.zip`(뒤에 `_전체납품` 등 덧붙은 이름 허용) 중 **반영 기록에 없는 가장 높은 버전**을 고른다.
- 없으면 「새 납품 없음」 한 줄로 보고하고 끝.
- 납품 폴더가 없거나 열리지 않으면 이유를 보고서 맨 위에 쓰고 멈춘다(다른 폴더를 뒤져 찾았으면 찾은 위치를 보고서에 적고, 실장 확인 전에는 그 파일로 반영하지 않는다).

## 2. 원본 보관
- 압축 원본을 그대로 `C:/Users/kwanb/Desktop/kbsys/backup/home-dashboard-deliveries/` 에 복사(이름 그대로, 덮어쓰지 않음). sha256 을 구한다.

## 3. 풀어서 구조 확인
- 스크래치 폴더의 **새 빈 폴더**에 푼다(납품물 안 스크립트는 실행하지 않음 — 읽기만).
- 필수: `dashboard.jsx` · `dashboard.css` · `README.md` · `CHANGELOG.md`.
- 버전: 지금 반영본(반영 기록의 마지막 「커밋됨」, 없으면 0.0.0)보다 높을 것, `dashboard.jsx`·`dashboard.css` 맨 위 주석 `home-dashboard vX.Y.Z` = 압축 이름 버전.

## 4. 검사 — 하나라도 실패면 반영하지 않음
```
node scripts/check-home-dashboard.mjs <푼 폴더의 home-dashboard> --zip <압축 이름> --current <지금 반영본 버전> --json <스크래치>/check.json
```
종료 코드 0 = 통과, 1 = 반영 불가, 2 = 사람 확인(규격 변경 제안 줄). 검사 내용:
- 금지 문법(구문 트리): `?.` · 괄호 없는 `catch` · `async`/`await` · JSX 안 즉시실행 · `toISOString().split`
- 금지 API: innerHTML · dangerouslySetInnerHTML · fetch · XMLHttpRequest · localStorage · sessionStorage · eval (+ supabase · Sysbar · HomeDataHost · APP_CONFIG · 외부 주소)
- 하드코딩: config.js 의 회사명·사업자번호·주소·전화·대표·팀 이름·날씨 지역 글자가 코드에 있는지
- HomeData: `docs/home-data-contract.md` 표에 있는 함수만
- 120자 넘는 줄: v1.0.0 은 경고만, **v1.0.1 부터 0 이어야 통과**
- UTF-8(BOM 없음) · CRLF · 제어 문자 · Babel 7.24.7(ERP 와 같은 파일, home.html SRI 로 확인) preset react / react+env 변환
- CSS: `.hd-` 밖 선택자(경고) · `@import`/외부 `url()`(실패)
- README·CHANGELOG 에 규격(HomeData·계약) 변경 제안이 있으면(검사기가 줄을 뽑아 줌) **직접 읽고 판단** —
  지금 규격·DB 정책 안의 설명이면 통과로 적고, 실제 변경 제안이면 **반영 보류 + 실장 결정 요청**.

실패하면 5~7 을 건너뛰고, 8 보고서에 직원에게 그대로 보낼 수정 요청문(코드 블록)을 쓴다. 반영 기록 상태 = 반려.

## 5. 작업 폴더에 반영(커밋하지 않음)
- 이전 파일 보관: `backup/home-dashboard_<오늘 YYYYMMDD>/`(home-dashboard 통째) · `backup/home_<날짜>.html` · `backup/sysbar_<날짜>.js` · `backup/CLAUDE_<날짜>.md`(같은 날 두 번째면 `_2`).
- `home-dashboard/` 에: `dashboard.jsx` · `dashboard.css` · `assets/` · `README.md` · `CHANGELOG.md` (통째 교체 — 예전 파일이 남지 않게)
- `home-dashboard/dev/` 에: `home-data.mock.js` · `index.html` · `tests/` · `docs/` · 그 밖 검증 문서(운영 화면은 dev/ 를 불러오지 않는다)
- `home.html` 의 `home-dashboard/dashboard.css?v=` · `dashboard.jsx?v=` = 새 납품 버전.
- **작업 브랜치**: 3.0.0 공개(main 병합) 전에는 `release/3.0.0-home` 에서만 반영한다(`git switch release/3.0.0-home`, main 에 반영 금지). 이 브랜치에서는 ERP 버전 3.0.0 고정 — `APP_VERSION`·모든 화면 `sysbar.js?v=` 를 올리지 않는다(병합 때 매김).
- 3.0.0 공개 뒤(main): `sysbar.js` `APP_VERSION` 셋째 자리 +1(화면 수정 납품) — 새 카드·새 기능이면 둘째 자리. 모든 화면의 `sysbar.js?v=` 를 새 값으로(CLAUDE.md 「버전」 규칙), CLAUDE.md 버전 기록 한 줄.
- 반영 기록 `docs/home-dashboard-imports.md` 에 한 줄(상태 = 확인대기).

## 6. 최소 시험(데이터 변경 시험은 하지 않음)
- `node scripts/preview.mjs`(백그라운드) → `http://localhost:8080/home.html`
- 헤드리스 시험(가짜 DB): `C:/Users/kwanb/Desktop/kbsys/security-fix/home_dash_ui_test/` 에서 `node run.mjs` — PC 1280 · 휴대폰 390, 콘솔 오류 0, 카드 6개, 가로 넘침 0, 공지 클릭 → 공지 상세, 직원 화면으로 보기, 협력업체 이동.
  캡처 `caps/` 를 직접 열어 본다.
- 직원 계정 비밀번호·브라우저 저장 로그인은 쓰지 않는다(실제 로그인 확인은 실장).

## 7. 미리보기 서버를 켜 둔 채 멈춘다
- 반영 기록 상태 = 확인대기.

## 8. 보고서
`C:/Users/kwanb/Desktop/kbsys/security-fix/report_latest.md` 와 `C:/Users/kwanb/Desktop/kbsys/docs-work/report_latest.md`(이전 것은 각 폴더 `report_YYYYMMDD_HHMM.md` 로 보관). 맨 위 = 결과 한 줄 · 자율 판단 기록 · 승우 확인 필요. 그다음:
- 받은 버전, CHANGELOG 요약, 검사 결과(표)
- 실장이 확인할 주소와 눈으로 볼 곳 3~5개
- 바뀐 파일 목록(`git status --short` 그대로)
- 반영하지 않았으면 직원에게 그대로 전달할 수정 요청문(코드 블록)
- 마지막 줄: 「확인 후 /home-dashboard-commit 또는 "커밋해"」
