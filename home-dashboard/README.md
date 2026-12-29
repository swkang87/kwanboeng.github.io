# home-dashboard v1.0.0

ERP에 삽입할 홈 화면 모듈입니다. 시험 페이지는 메모리 안의 가짜 데이터를 사용하며 실제 ERP·DB·날씨 서버·회사 계정에 접근하지 않습니다. 새로고침하면 시험용 변경 내용이 초기화됩니다.

## 실행

Python 3가 있다면 이 폴더에서 아래 명령을 실행하고 http://127.0.0.1:8000/index.html 을 엽니다. 다른 정적 웹서버를 써도 됩니다. 파일을 더블클릭하는 file:// 방식은 Babel의 JSX 로딩 제한 때문에 지원하지 않습니다.

```text
python -m http.server 8000 --bind 127.0.0.1
```

npm 설치나 빌드는 없습니다. React 18.3.1·ReactDOM 18.3.1·Babel standalone 7.26.10을 고정된 HTTPS CDN에서 읽으므로 최초 실행에는 해당 CDN에 접근할 수 있어야 합니다. 주소는 index.html에 있습니다. 실사용 ERP가 외부 스크립트나 Babel 브라우저 변환을 CSP로 제한한다면 담당자가 배포 정책을 확인해야 합니다.

## ERP 연결

1. dashboard.css와 dashboard.jsx, assets 폴더를 ERP의 정적 자원 위치에 둡니다.
2. React 18 UMD·ReactDOM·Babel을 준비하고 window.HOME_CONFIG와 실제 window.HomeData를 먼저 제공합니다.
3. 시험용 home-data.mock.js는 ERP에 넣지 않습니다.
4. `<script type="text/babel" src="dashboard.jsx">`가 실행된 다음 `window.HomeDashboard(rootElement, options)`를 호출합니다.
5. 해당 ERP 화면을 떠날 때 반환 객체의 `destroy()`를 호출합니다. 같은 요소에 다시 마운트하면 이전 마운트가 정리됩니다.

```javascript
window.HOME_CONFIG = {
  companyName: "표시할 회사명",
  logoUrl: "",                 // 비워 두면 로고 없이 표시
  primaryColor: "#3568c6",
  weatherLabel: "표시할 지역명",
  mobileMaxWidth: 768
};
// HomeData는 ERP 담당자가 아래 계약대로 제공합니다.
var home = window.HomeDashboard(document.getElementById("erp-home"), {
  onOpenNotice: function (id) { /* ERP 공지 상세 화면 연결 */ }
});
// 화면을 떠날 때: home.destroy();
```

회사의 이름·로고·색·지역은 HOME_CONFIG에서 받습니다. 팀·직원 이름은 지정된 HomeData 응답에서 받습니다. HOME_CONFIG에는 팀 필드가 없는 원래 계약을 유지했습니다. 임의의 사이트를 자동으로 열지 않으며 공지 클릭은 제공한 콜백만 호출합니다.

## 카드와 권한

| 카드 | 기능 |
|---|---|
| 인사 | 사용자별 제목·설명 편집 |
| 날씨 | 현재·시간별 기온과 강수확률, 오류·마지막 갱신 표시. 값이 없으면 빈칸 |
| 오늘 현황 | 직원 15명 시험 데이터, 기본 4열 바둑판. canEdit인 직원의 출장·복귀만 변경 |
| 일정 | 월요일부터 일요일까지 이번 주 일정, 읽기 전용 |
| 공지 | 최근 5개, 클릭 콜백 |
| 투표 | 만들기·투표·변경·취소, 관리 권한의 후보 추가·삭제·마감·삭제 |

직원 명단·이름·연차는 ERP가 관리합니다. 직원 추가/삭제 화면은 없습니다. 마감 투표는 투표와 후보를 바꿀 수 없습니다. 기록 삭제만 canManage와 확인창으로 허용합니다. 서버는 화면의 canEdit/canManage 표시와 별개로 실제 사용자 권한을 반드시 확인해야 합니다.

화면 편집에서 카드 순서·폭·높이·숨김을 저장합니다. 밝게/어둡게도 사용자 설정으로 저장합니다. 모바일 기준 폭 이하는 한 열로 표시하고 화면 편집 버튼을 숨깁니다. 데스크톱용 저장 배치는 유지합니다.

## HomeData 계약

제공받은 작업지시문의 함수 이름과 응답 구조를 유지했습니다. 각 함수는 Promise를 반환하고 실패하면 사용자에게 보여줄 한국어 Error로 거절합니다. 유일한 예외인 subscribe(callback)는 호출 즉시 해제 함수를 반환합니다. 이 예외는 원래 규격의 구독 해제 형태를 따릅니다.

- getMe(), getPrefs(), savePrefs(prefs)
- getWeather(), getToday(), setTrip(userId, {destination, returnAt}), clearTrip(userId)
- getEvents(fromDate, toDate), getNotices(limit)
- listPolls(), createPoll({title, date, options})
- vote(pollId, optionId), unvote(pollId)
- addOption(pollId, title), removeOption(pollId, optionId)
- closePoll(pollId), deletePoll(pollId)
- subscribe(callback) → 해제 함수. 이벤트는 `{type:'today'|'poll'|'notice'|'event'|'weather'}`이며 해당 카드만 다시 읽습니다.

날짜는 YYYY-MM-DD, 일정의 시작·끝 시각은 HH:mm입니다. 갱신 시각·출장 복귀 예정(returnAt)·시간별 예보 time은 시간대가 포함된 날짜시각 문자열이며, 복귀 예정 미입력은 null입니다. 업무 날짜는 한국시간을 기준으로 합니다. getEvents의 시작·끝은 해당 주 월요일~일요일이며 양 끝을 포함합니다. 투표 생성 후보는 2~12개입니다. 이 모듈은 서버 데이터베이스/권한/날씨 수집을 구현하지 않습니다. 실제 데이터 이관은 회사 담당자의 별도 작업입니다.

## 시험과 확인 범위

메모리 가짜 구현은 300ms 지연을 흉내 냅니다. `index.html?fail=weather`로 날씨 오류를 시험할 수 있습니다. `today,polls,events,notices,prefs,me`도 지원하고 쉼표로 묶을 수 있습니다. `?fail=all`은 전체 요청을, `?fail=savePrefs`처럼 함수명을 적으면 그 요청만 실패시킵니다. subscribe는 동기 구독이므로 실패 주입 대상에서 제외합니다. 자동시험 결과와 화면 캡처는 검증결과.md에 기록합니다.

검사 소스는 tests에 있습니다. Node.js로 HomeDataMockTests.js를 실행할 수 있습니다. 화면 검사는 Windows/.NET Framework/WebView2 SDK를 쓰는 선택 개발 도구이며 제품의 외부 라이브러리에는 포함되지 않습니다. CAD 도우미 A 작업원본의 sdk/webview2 또는 같은 버전 SDK 경로를 시험 실행기에 명시하세요. 브라우저 시험용 실행 파일·프로필·서버 로그는 납품하지 않습니다.

실제 ERP의 HomeData 구현·DB·로그인·서버 권한·실시간 전송 수단과 최종 CSP 배포 설정은 확인 대상 밖입니다. 이번 결과물은 담당자가 해당 계약을 연결하기 위한 화면 모듈입니다.

## 자료 출처

화면·CSS·일러스트·아이콘은 이번 모듈용 소스로 작성했습니다. 회사 로고·실제 직원 정보는 포함하지 않았습니다. 런타임 라이브러리는 React/ReactDOM 18.3.1과 Babel standalone 7.26.10이며 index.html의 고정 unpkg URL에서 각 프로젝트 배포 파일을 가져옵니다. 별도의 아이콘·차트·UI 라이브러리는 없습니다.

## 화면 캡처

자동 화면 검사에서 만든 전체 페이지 캡처입니다. 세 가지 폭 각각 밝은/어두운 테마를 확인합니다.

| 화면 폭 | 밝게 | 어둡게 |
|---|---|---|
| 1400px | ![1400 밝게](docs/screenshots/dashboard-1400-light.png) | ![1400 어둡게](docs/screenshots/dashboard-1400-dark.png) |
| 1024px | ![1024 밝게](docs/screenshots/dashboard-1024-light.png) | ![1024 어둡게](docs/screenshots/dashboard-1024-dark.png) |
| 390px | ![390 밝게](docs/screenshots/dashboard-390-light.png) | ![390 어둡게](docs/screenshots/dashboard-390-dark.png) |
