# 홈페이지 방문자(GA4) — 연결 값 등록과 납품 항목

값(키·속성 ID)은 이 문서에 적지 않는다.

## 등록 순서
1. Google Cloud 프로젝트에서 **Google Analytics Data API** 를 켜고 서비스 계정을 만든 뒤 JSON 키를 받는다(프로젝트 역할은 필요 없음).
2. GA4 → 관리 → 속성 액세스 관리에서 그 서비스 계정 메일을 **뷰어**로 추가한다.
3. GA4 → 관리 → 속성 세부정보의 **속성 ID(숫자)** 를 확인한다. `G-` 로 시작하는 측정 ID 가 아니다. 보고 시간대가 대한민국인지도 본다(날짜를 한국시간으로 보내므로 다르면 숫자가 어긋난다).
4. Supabase 대시보드 → Edge Functions → Secrets 에 `GA4_PROPERTY_ID` 와 `GA4_SA_JSON`(JSON 파일 내용 전체)을 넣는다. 함수를 다시 배포하지 않아도 된다.
5. 관리포털 → 시스템 → 「새로 보기」. 오류 뒤에는 5분 기다렸다 누른다.

## 화이트라벨 납품 체크리스트에 더할 것
- [ ] 표 `site_visits_cache`(`02_apply.sql`)
- [ ] Edge Function `site-visits`(verify_jwt = true)
- [ ] Secret `GA4_PROPERTY_ID` · `GA4_SA_JSON`(그 회사 것)
- [ ] config.js `SYSTEM.VISITS`(REPORT_URL · GAMES_LABEL · PAGE_NAMES, 안 쓰면 ENABLED = false)

## 시험
```
node --experimental-strip-types docs/site-visits/test/fn_test.mjs
node docs/site-visits/test/ui_test.mjs <node_modules 폴더> <사진 폴더>
```
