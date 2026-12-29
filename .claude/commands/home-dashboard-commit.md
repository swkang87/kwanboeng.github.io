# /home-dashboard-commit — 확인된 home-dashboard 반영분 커밋(실장 「커밋해」와 같음)

실장이 미리보기를 확인하고 「커밋해」라고 했을 때만 실행한다. 대상 = 반영 기록 `docs/home-dashboard-imports.md` 의 마지막 「확인대기」 줄.

## 1. 파일 대조
- `git status --short` 의 바뀐 파일이 보고서(`C:/Users/kwanb/Desktop/kbsys/security-fix/report_latest.md`) 「바뀐 파일 목록」과 같은지 확인한다.
- 목록에 없는 파일이 섞여 있거나, 목록의 파일이 빠져 있으면 **커밋하지 않고 멈춰** 차이를 보고한다.

## 2. 커밋
- 그 파일들만 이름을 적어 `git add <파일…>` (**`git add -A` · `git add .` 금지**).
- 반영 기록의 그 줄 상태를 「커밋됨」으로 고치고(같은 커밋에 포함), 메시지 `home-dashboard vX.Y.Z 반영` + 다음 줄에 ERP 버전·한 줄 요약.
- 커밋 메시지 끝에 지금 대화의 커밋 서명 줄(Co-Authored-By)을 붙인다.

## 3. 푸시 · 정리
- **3.0.0 공개 전(`release/3.0.0-home`)**: 이 브랜치에 로컬 커밋만 — 푸시·main 병합 금지(실장이 3.0.0 공개를 따로 지시할 때 병합). 3.0.0 공개 뒤(main): `git push origin main`(force 금지). 실패하면 멈추고 보고.
- 미리보기 서버 종료: `node scripts/preview.mjs --stop`
- 푸시 뒤 공개 페이지 확인: `https://kwanboeng.com/home.html` 의 `home-dashboard/dashboard.jsx?v=` · `sysbar.js?v=` 가 새 값인지(로그인 화면만 보여도 됨).
- 보고서 맨 위 결과 한 줄을 「커밋됨(커밋 해시)」로 고친다.

## 되돌리기 — 실장이 「되돌려」라고 하면
- **커밋 전**: 이번 반영 파일만 이전 상태로 — 고친 파일은 `git restore <파일…>`(보고서 목록의 파일만), 새로 생긴 파일·폴더는 보고서 목록의 것만 지운다(목록 밖 파일은 건드리지 않음).
  미리보기 서버를 끄고, 반영 기록에 그 버전 줄을 「반려」로 남긴다(반영 기록 파일은 되돌리지 않고 이 한 줄만 고침).
- **커밋·푸시 뒤**: 커밋 기록을 고치지 않는다(`reset`·`push --force` 금지). `git revert <해시>` 로 되돌리는 새 커밋 — 실장에게 한 번 확인받고 진행.
