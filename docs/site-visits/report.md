# 관리포털 「시스템」 — 홈페이지 방문자 카드(GA4) 보고서 (2026-12-22, v2.50.0)

## 1. 결과 한 줄
캐시 표와 서버 함수는 적용·배포했고, 화면은 승우 확인 뒤 `main` 에 합쳐 공개 주소에 반영됐다(커밋 `189ca7c`, v2.50.0 확인). 시험은 모두 통과했고, **GA4 연결을 마쳐 실제 숫자가 들어온다**(2026-12-22 16:10, 어제 · 최근 7일이 GA4 화면과 같음). 관리자 계정의 PC·휴대폰 화면 모양은 아직 확인하지 못했다.

## 2. 자율 판단 기록
| 정한 것 | 이유 | 되돌리기 |
|---|---|---|
| 작업 가지에 먼저 푸시하고, 승우 답을 받은 뒤 `main` 에 합침 | 이 클라우드 작업은 지정된 가지에만 올릴 수 있게 돼 있음 | — |
| 산출물·보고서를 `docs/site-visits/` 에 둠 | 승우 PC 의 `security-fix\` 가 이 환경에 없음. `docs/bid/` 전례를 따름. 키·취약점 내용 없음 | 폴더를 옮기면 됨 |
| `backup/` 사본은 만들지 않음 | git 에서 빠지는 폴더라 이 환경과 함께 사라짐 | 바뀌기 전 = 커밋 `0cbc75e` |
| 한국 날짜가 바뀌면 1시간 안이어도 새로 받음 | 자정 뒤 전날 숫자가 「오늘」로 보임 | handler.ts `age` 조건 |
| 하루 넘은 숫자는 「오늘」 대신 날짜로 표시 | 실패가 이어질 때 옛 숫자를 오늘로 오해하지 않게 | admin-system.html `isToday` |
| 많이 본 페이지만 실패하면 나머지는 정상 처리, 그 칸은 「받지 못했어요」 | 숫자 4개까지 버릴 이유가 없음. 다시 받는 것은 1시간 뒤(새로 보기는 10분) | ga.ts `fetchVisits` |
| 속성 ID 가 숫자가 아니면 GA4 를 부르지 않고 안내 | `G-` 측정 ID 를 넣는 실수가 흔함 | handler.ts |

전체 되돌리기: config.js `SYSTEM.VISITS.ENABLED = false`(카드·호출 없음). 표까지 지우려면 `03_rollback.sql`(승우 확인 뒤).

## 3. 승우 확인 필요
1. ~~`main` 에 합치기~~ — 완료(2026-12-22).
2. ~~비밀값 등록~~ — 완료(2026-12-22). `GA4_PROPERTY_ID` · `GA4_SA_JSON` 저장, 저장된 값의 해시가 원본과 같음, 다른 비밀값 변화 없음. Analytics Data API 는 이미 켜져 있었음.
   - GA4 관리 화면은 새 서비스 계정을 「이메일이 Google 계정과 일치하지 않습니다」로 거부했다(3번). Admin API v1alpha `properties.accessBindings.create` 실행 페이지로 뷰어를 추가하니 됐다. 다른 회사 납품 때 같은 오류가 나면 이 방법을 쓴다.
   - 비밀값은 Supabase CLI `secrets set` 으로 넣었다. 저장 전에 사람의 확인을 요구하므로 승우가 실행 창에서 Y 를 눌렀다. 키 내용은 화면·파일·저장소에 남기지 않음.
3. ~~GA4 화면과 어제 · 최근 7일 숫자 비교~~ — 완료(2026-12-22). 둘 다 같음(최근 7일 = 오늘 포함), 보고 시간대 대한민국(GMT+09:00).
4. 관리자 계정으로 PC·휴대폰 화면 확인(모양 — 서버가 받은 숫자는 캐시 표에서 확인함).
5. 저장소 밖 납품 체크리스트에 `README.md` 의 4줄 옮기기(이 환경에서 그 파일을 고칠 수 없음).

## 4. 검증
### 배포된 함수 · DB(실제 서버)
| 시나리오 | 기대 | 실제 | 결과 |
|---|---|---|---|
| 토큰 없이 호출 | 401 | 401 | PASS |
| 공개 키만으로 호출 | 401 | 401 「로그인이 필요해요.」 | PASS |
| 배포본 소스 = 저장소 소스(3파일) | 같음 | 같음 | PASS |
| anon · authenticated 의 캐시 표 읽기·쓰기 8가지 | 모두 거부 | 모두 거부 | PASS |
| service_role 읽기·쓰기 / RLS 켬 · 정책 0 | 됨 / 맞음 | 됨 / 맞음 | PASS |
| 로그인 계정 19개 `has_perm('system')`(역할 흉내, 전부 되돌림) | 관리자·관리팀만 허용 | 허용 3 · 거부 16(협력업체 7 포함) | PASS |

로그인한 사람의 200 · 403 은 실제 계정으로 부르지 않았다. 위 권한 판정(실제 DB)과 아래 가짜 서버 시험으로 나눠 확인했다.

### 함수(가짜 GA4)
| 시나리오 | 기대 | 실제 | 결과 |
|---|---|---|---|
| 3월 31일의 지난달 기간(평년) | "2026-02-01~2026-02-28" | "2026-02-01~2026-02-28" | PASS |
| 3월 31일의 지난달 기간(윤년) | "2028-02-01~2028-02-29" | "2028-02-01~2028-02-29" | PASS |
| 1월의 지난달 = 전년 12월 | "2026-12-01~2026-12-15" | "2026-12-01~2026-12-15" | PASS |
| 한국시간 00:30 의 오늘(UTC 전날) | "2026-12-22" | "2026-12-22" | PASS |
| 최근 7일 = 오늘 포함 | {"name":"last7","startDate":"2026-12-16","endDate":"2026-12-22"} | {"name":"last7","startDate":"2026-12-16","endDate":"2026-12-22"} | PASS |
| 최근 30일 = 오늘 포함 | "2026-11-23" | "2026-11-23" | PASS |
| 유입 gemini.google.com | "ai" | "ai" | PASS |
| 유입 chatgpt.com | "ai" | "ai" | PASS |
| 유입 copilot.microsoft.com | "ai" | "ai" | PASS |
| 유입 m.search.naver.com | "naver" | "naver" | PASS |
| 유입 google | "google" | "google" | PASS |
| 유입 (direct) | "direct" | "direct" | PASS |
| 유입 (not set) | "etc" | "etc" | PASS |
| 유입 bing | "etc" | "etc" | PASS |
| 권한: 토큰 없음 | 401 | 401 | PASS |
| 권한: 비로그인 토큰 | 401 | 401 | PASS |
| 권한: system 없음 → 403, GA4 호출 0 | [403,0] | [403,0] | PASS |
| 권한: system 있음 | 200 | 200 | PASS |
| 비밀값 없음 → 200 configured:false, 호출 0 | [200,false,0] | [200,false,0] | PASS |
| 측정 ID 를 넣음 → 오류 안내, 호출 0 | [200,true,true,0] | [200,true,true,0] | PASS |
| JSON 깨짐 → 오류 안내 | [200,true,null] | [200,true,null] | PASS |
| 기간별 방문자(행 순서와 무관) | {"today":3,"yesterday":9,"last7":40,"month":120} | {"today":3,"yesterday":9,"last7":40,"month":120} | PASS |
| 체험하기 — 없는 기간은 0 | {"today":0,"yesterday":0,"last7":0,"month":4} | {"today":0,"yesterday":0,"last7":0,"month":4} | PASS |
| 지난달 같은 기간 | {"users":100,"startDate":"2026-11-01","endDate":"2026-11-22"} | {"users":100,"startDate":"2026-11-01","endDate":"2026-11-22"} | PASS |
| 일별 30개 · 빈 날 0 | [30,{"date":"2026-11-23","users":0},9,{"date":"2026-12-22","users":3}] | [30,{"date":"2026-11-23","users":0},9,{"date":"2026-12-22","users":3}] | PASS |
| 유입 합계 | [{"key":"naver","sessions":5},{"key":"google","sessions":10},{"key":"direct","sessions":7},{"key":"ai","sessions":2},{"key":"etc","sessions":1}] | [{"key":"naver","sessions":5},{"key":"google","sessions":10},{"key":"direct","sessions":7},{"key":"ai","sessions":2},{"key":"etc","sessions":1}] | PASS |
| 첫 화면 합치기(20+15) → 상위 5개 | [{"path":"/","views":35},{"path":"/service-permit.html","views":30},{"path":"/a","views":5},{"path":"/b","views":4},{"path":"/c","views":3}] | [{"path":"/","views":35},{"path":"/service-permit.html","views":30},{"path":"/a","views":5},{"path":"/b","views":4},{"path":"/c","views":3}] | PASS |
| 호출 = 토큰 1 · batch 1(보고서 5) · runReport 1 | [1,1,5,1] | [1,1,5,1] | PASS |
| JWT 서명 맞음 · 읽기 전용 scope 만 | [true,"https://www.googleapis.com/auth/analytics.readonly"] | [true,"https://www.googleapis.com/auth/analytics.readonly"] | PASS |
| 자료 0건 → 0(실패 아님) | [null,0,0,null] | [null,0,0,null] | PASS |
| 페이지 보고서만 실패 → null + 안내 | [3,null,"일부 숫자를 받지 못했어요."] | [3,null,"일부 숫자를 받지 못했어요."] | PASS |
| 보고서 빠짐 → 0 이 아니라 null | [null,null,null,null] | [null,null,null,null] | PASS |
| 59분 뒤 다시 부르지 않음 | 1 | 1 | PASS |
| 61분 뒤 새로 받음 | 2 | 2 | PASS |
| force 9분 → 안 받음 | 2 | 2 | PASS |
| force 11분 → 받음 | 3 | 3 | PASS |
| 자정이 지나면 1시간 안이어도 새로 받음 | [2,"2026-12-23"] | [2,"2026-12-23"] | PASS |
| 실패 → 마지막 값 + 기준 시각 + 문구 | [200,true,120,true,true] | [200,true,120,true,true] | PASS |
| 실패 뒤 4분 force → 안 부름, 마지막 값 | [2,true,120] | [2,true,120] | PASS |
| 실패 뒤 6분 → 다시 받음, 오류 지움 | [3,false,null] | [3,false,null] | PASS |
| 실패(token) · 마지막 값 없음 → 문구만 | [200,null,null,true] | [200,null,null,true] | PASS |
| 실패(net) · 마지막 값 없음 → 문구만 | [200,null,null,true] | [200,null,null,true] | PASS |
| 실패(down) · 마지막 값 없음 → 문구만 | [200,null,null,true] | [200,null,null,true] | PASS |
| 응답·로그·캐시에 메일·토큰·키 없음 | [false,false,false,false] | [false,false,false,false] | PASS |

PASS 44 · FAIL 0

### 화면(가짜 서버, PC 1280 · 휴대폰 390)
| 시나리오 | 결과 |
|---|---|
| 1280 loading: 백업·사용량 그대로 | PASS |
| 1280 loading: 가로 넘침 0 · JS 오류 0 | PASS |
| 1280 불러오는 중 문구 | PASS |
| 1280 unset: 백업·사용량 그대로 | PASS |
| 1280 unset: 가로 넘침 0 · JS 오류 0 | PASS |
| 1280 설정 전 문구 | PASS |
| 1280 failed: 백업·사용량 그대로 | PASS |
| 1280 failed: 가로 넘침 0 · JS 오류 0 | PASS |
| 1280 실패: 안내 + 마지막 값 | PASS |
| 1280 normal: 백업·사용량 그대로 | PASS |
| 1280 normal: 가로 넘침 0 · JS 오류 0 | PASS |
| 1280 정상: 숫자 · 증감 · 체험하기 | PASS |
| 1280 정상: 이름 바꾸기 · 모르는 경로 그대로 | PASS |
| 1280 숫자 칸 4열 | PASS |
| 1280 카드 자리 = 사용량 아래 | PASS |
| 1280 그래프 폭 = 칸 폭(오늘 막대 안 잘림) | PASS |
| 1280 툴팁(날짜 · 인원 · 집계 중) | PASS |
| 1280 툴팁 때도 넘침 0 | PASS |
| 1280 새로 보기 = force | PASS |
| 1280 함수 500 → 보이던 숫자 유지 + 안내, 백업 그대로 | PASS |
| 390 loading: 백업·사용량 그대로 | PASS |
| 390 loading: 가로 넘침 0 · JS 오류 0 | PASS |
| 390 불러오는 중 문구 | PASS |
| 390 unset: 백업·사용량 그대로 | PASS |
| 390 unset: 가로 넘침 0 · JS 오류 0 | PASS |
| 390 설정 전 문구 | PASS |
| 390 failed: 백업·사용량 그대로 | PASS |
| 390 failed: 가로 넘침 0 · JS 오류 0 | PASS |
| 390 실패: 안내 + 마지막 값 | PASS |
| 390 normal: 백업·사용량 그대로 | PASS |
| 390 normal: 가로 넘침 0 · JS 오류 0 | PASS |
| 390 정상: 숫자 · 증감 · 체험하기 | PASS |
| 390 정상: 이름 바꾸기 · 모르는 경로 그대로 | PASS |
| 390 숫자 칸 2열 | PASS |
| 390 카드 자리 = 사용량 아래 | PASS |
| 390 그래프 폭 = 칸 폭(오늘 막대 안 잘림) | PASS |
| 390 툴팁(날짜 · 인원 · 집계 중) | PASS |
| 390 툴팁 때도 넘침 0 | PASS |
| 390 새로 보기 = force | PASS |
| 390 함수 500 → 보이던 숫자 유지 + 안내, 백업 그대로 | PASS |
| 403 · 값 없음 → 안내만, 백업·사용량 그대로 | PASS |
| 사용량 실패해도 방문자는 보임 | PASS |
| 지난달 0 → 증감 없음 | PASS |
| 지난달 null → 증감 없음 | PASS |
| 받지 못한 값 = — / 안내 | PASS |
| 전부 0건 → 오류 없이 표시 | PASS |
| 어제 받아 둔 숫자 → 「오늘」 대신 날짜 | PASS |
| ENABLED=false → 카드 없음 · 호출 0 | PASS |

PASS 48 · FAIL 0

시험 중 찾아 고친 것: 왼쪽 메뉴가 자리 잡기 전에 폭을 재서 그래프의 오늘 막대가 잘림 / 긴 페이지 주소가 휴대폰 화면을 옆으로 밀어냄.

그 밖: Babel 변환 · config.js 문법 통과, 개행·BOM 원본과 같음, `PAGE_NAMES` = site-profile.json 공개 페이지 15개와 일치, `sysbar.js?v=2026122201`(18개 화면).
