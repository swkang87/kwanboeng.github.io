/**
 * ╔══════════════════════════════════════════════════════════════╗
 * ║              WHITE-LABEL CONFIGURATION FILE                  ║
 * ║  이 파일만 수정하면 다른 회사에 동일한 시스템을 납품할 수 있습니다.  ║
 * ╚══════════════════════════════════════════════════════════════╝
 *
 * 납품 시 체크리스트:
 *  1. 회사 정보 (Company Info) 섹션 수정
 *  2. 연락처 (Contact) 섹션 수정
 *  3. 색상 테마 (Theme Colors) 섹션 수정 (선택)
 *  4. Supabase 프로젝트 새로 생성 후 URL/KEY 교체
 *  5. 비회원 둘러보기 (GUEST) 사용 여부·숨길 메뉴 조정
 */

var APP_CONFIG = {

  // ── 회사 정보 (Company Info) ──────────────────────────────────
  COMPANY_KO:     '(주)관보종합기술단',
  COMPANY_KO_EM:  '관보종합기술단',    // em태그 강조 없는 버전
  COMPANY_EN:     'KWANBO ENGINEERING CO., LTD.',
  COMPANY_SHORT:  '관보종합기술단',    // 짧은 이름 (시스템 헤더 등)
  RELEASE_LABEL:  '시범판',           // 회사 이름 옆 표시(왼쪽 메뉴·관보ERP 앱). 정식 공개 때 '' 로 비우면 사라진다
  DESKTOP_APP_NAME: '관보ERP',        // 데스크탑 앱 이름(desktop-app app.config.json appName 과 같게, 2026-11-25 1.4.8~) — desktop/ 안내 페이지가 씀
  COMPANY_BIZ_NO: '604-81-29017',     // 사업자등록번호 (세금계산서 매입/매출 판별용)
  CEO_NAMES:      ['강호갑', '이수금'], // 대표이사 (공동대표면 여러 명, 1인 회사는 1명만)
  LOGO_URL:       'logo.png',
  SINCE:          '1987',             // 설립연도

  // ── 연락처 (Contact) ─────────────────────────────────────────
  ADDRESS:          '부산광역시 연제구 거제대로 270, 301호 (거제동, 종근당빌딩)',
  TEL:              '051) 853-2633',
  FAX:              '051) 853-4893',
  EMAIL_DESIGN:     'kwanboeng@naver.com',
  EMAIL_CONTRACT:   'kwanboacc@naver.com',
  MOBILE_NAME:      '강승우 실장',
  MOBILE:           '010-9315-2914',
  MOBILE_TEL:       '01093152914',
  COPYRIGHT_YEAR:   null,

  // ── 색상 테마 (Theme Colors) ─────────────────────────────────
  COLOR_PRIMARY:  '#0f172a',   // 메인 네이비 (시스템 UI 기준색)
  COLOR_PRIMARY2: '#1b3a6b',   // 서브 네이비
  COLOR_ACCENT:   '#c41e1e',   // 레드 포인트
  COLOR_GOLD:     '#b8902a',   // 골드 포인트
  COLOR_BAND_LINE:'#1d4ed8',   // ERP 셸(관보ERP 앱) 안 제목 띠 아래 선 — 셸이 그리는 검은 띠 한 줄의 아래 선(셸 3.0.4~ · 3.0.5 셸 한 줄)

  // ── Supabase ─────────────────────────────────────────────────
  SUPABASE_URL:   'https://pxtddjilxwomzfsjhmvn.supabase.co',
  SUPABASE_KEY:   'sb_publishable_M2fWxHmHFMLfdtRConOuMg_GfIMv9bS',

  // ── 관리 설정 ─────────────────────────────────────────────────
  ADMIN_TEAM_NAME: '관리팀',          // 관리포털 접근 팀명
  SESSION_PREFIX:  'kwanbo',          // 스토리지 키 prefix
  TIME_ZONE:       'Asia/Seoul',      // 화면에 보이는 시각의 기준(DB 는 UTC 로 저장 — 표시는 Sysbar.dtText · dtDate 로만, 2026-12-02)
  AUTH_DOMAIN:     'kwanbo.internal', // 로그인 이메일 도메인
  // 설치한 휴대폰 앱(안드로이드 APK/TWA·PWA 홈 화면 앱, standalone)에서만 직접 로그아웃 전까지 로그인 유지.
  // PC·휴대폰 브라우저(설치 안 함)·데스크탑 앱(Tauri)에는 적용되지 않는다(2026-11-18). false = 설치 앱도 기존 정책.
  APP_KEEP_LOGIN:  true,

  // ── 표시 라벨 (키 = DB 값, 화면 표시만 바꾼다) ─────────────────────
  // full = 필터 칩·입력 창 등 넓은 자리, short = 표 안의 좁은 배지. DB 값은 바꾸지 않는다.
  CATEGORY_LABELS: {
    '관급':     { full: '관급',     short: '관급' },
    '사급':     { full: '사급',     short: '사급' },
    '기술지원': { full: '기술지원', short: '기술지원' },
    '감리':     { full: '감리',     short: '감리' },
  },
  ENTRY_TYPE_LABELS: {            // 수금 내역 entry_type
    both:           { full: '수금',     short: '수금' },
    outsource_only: { full: '외주비만', short: '외주비' },
    supervision:    { full: '감리',     short: '감리' },
  },

  // ── 수금관리(admin-perf) — 용역수금 + 용역지출(외주비·기타경비) (2026-12-01) ──────────
  // 회사 전체 자금·통장 장부는 범위 밖. 분류·업무 구분·지출 구분 이름은 여기 한 곳(DB 값은 그대로).
  PERF: {
    CATEGORIES: [                   // projects.category(DB 값). 순서 = 필터·정렬 순서. color = 테두리, bg/tx = 배지
      { key: '관급',     color: '#2563eb', bg: '#dbeafe', tx: '#1e40af' },
      { key: '사급',     color: '#059669', bg: '#dcfce7', tx: '#15803d' },
      { key: '기술지원', color: '#d97706', bg: '#fef3c7', tx: '#92400e' },
    ],
    WORK_TYPES: ['설계', '감리', '지반', '측량', '세척', '안전점검'],  // projects.work_type 값 목록(비워 두면 미지정)
    EXPENSE_TYPES: {                // project_expenses.expense_type(DB 값) → 화면 이름
      outsource: '외주비',
      other:     '기타경비',
    },
    VENDOR_KINDS: { external: '외부 외주처', internal_team: '내부 독립채산팀' },  // vendors.kind
    // 수금·지급 내역 맨 위 「구분별 수금 요약」(2026-12-04). 한 수금은 한 칸에만:
    //   ① 프로젝트 업무 구분(work_type)이 WORK_TYPE_GROUPS 의 key 면 그 칸 ② 아니면 분류(CATEGORIES key) ③ 둘 다 아니면 UNCAT(0이면 숨김)
    //   ORDER = 칸 순서(분류 key · 업무 구분 key 를 섞어 씀). 분류 칸 색은 CATEGORIES 그대로
    SPLIT: {
      ORDER: ['관급', '사급', '감리', '기술지원'],
      WORK_TYPE_GROUPS: [ { key: '감리', color: '#7c3aed', bg: '#ede9fe', tx: '#5b21b6' } ],  // key = WORK_TYPES 값
      UNCAT: { key: '미분류', color: '#94a3b8', bg: '#f1f5f9', tx: '#475569' },
    },
    MATCH_WINDOW_DAYS: 30,          // 수금 ↔ 매출 세금계산서 자동 매칭 허용 날짜 차(±일)
    EXCEL_PREFIX: '수금관리',       // 엑셀 파일 이름 앞부분
  },

  // ── 용역별 기여도(업무관리 「내 용역」 = contrib.html, 2026-12-09) ── 팀원 본인 입력 → PM 조정(합계 100%) → 관리부 확정
  //   연도·기간·공지 문구·제외 분류는 DB contribution_periods(관리부 화면 「설정」에서 고침). 여기는 화면 이름·새 연도 기본값만.
  //   EXCLUDE_CATEGORIES = 새 연도를 만들 때 넣는 제외 분류 기본값(projects.category). 대상 = 그해 수금이 있는 용역 − 제외 분류
  //   DEFAULT_NOTICE = DB 공지 문구가 비었을 때 보이는 안내
  CONTRIB: {
    MENU_LABEL: '내 용역',
    EXCLUDE_CATEGORIES: ['기술지원'],
    EXCLUDE_WORK_TYPES: ['감리'],
    EXCLUDE_NO_PM: true,
    NOTICE_TITLE: '용역 실적 입력 안내',
    DEFAULT_NOTICE: '참여한 용역에 본인이 맡은 몫을 %로 적어 주세요. 여러 용역의 합계를 맞출 필요는 없습니다. 기여도 산정 기준은 관리부가 안내합니다.',
    EXCEL_PREFIX: '기여도',
    NOTE_LABEL: '기여 내용',                                   // % 옆 글 칸 이름(팀원·PM·관리부 · 엑셀 열)
    NOTE_PLACEHOLDER: '예: 실시설계 도면 작성, 인허가 서류',
    NOTE_MAX: 100,                                             // 최대 글자 수 — DB 제약(contribution_entries_note_len)도 100, 늘리려면 DB 도 같이
  },

  // ── 계약서 자동등록 (project.html 관리 → 새 프로젝트 등록) ────────
  // 나라장터 전자계약서 PDF를 읽어 프로젝트를 등록·변경한다. 우리 회사 판별은 COMPANY_BIZ_NO 를 쓴다.
  CONTRACT_IMPORT: {
    PDF_BUCKET:       'contract-pdfs', // 계약서 원본 보관 Storage 버킷 (supabase/sql/contract_pdfs.sql 로 생성)
    DEFAULT_CATEGORY: '관급',          // 계약서로 등록할 때의 분류
    DEFAULT_STATUS:   '진행중',        // 계약서로 등록할 때의 상태
  },

  // ── 프로젝트 상태 (2026-12-01 「계약취소」 추가) ────────
  // DB projects.status 제약과 같은 값(진행중·중지·완료·계약취소). 값(키)은 DB 값이라 바꾸지 말고 색·안내 문구만 회사에 맞게.
  //   INACTIVE = 진행 목록에서 빼는 상태(주간보고·진행 목록·서류 프로젝트 고르기 기본 제외 — 전체 보기에서는 회색)
  //   NO_DUE   = 받을 돈·줄 돈 계산(미수·지급할 외주비·예상 수금·확인 필요)에서 빼는 상태. 이미 오간 돈(수금·지급)은 그해 숫자에 그대로.
  // ── 주간보고에서 뺄 업무 구분(projects.work_type, 2026-12-02) — 공정관리 주간보고 표·향후 2주 공정·금주 보고 숫자·인쇄, 주간보고 가져오기 ──
  //   내 프로젝트·월간달력·전체 프로젝트·관리 탭·수금관리에는 그대로 보인다. 빈 배열이면 빼지 않음
  WEEKLY_EXCLUDE_WORK_TYPES: ['감리'],
  // ── 공정관리 주간보고 인쇄 기본 용지(2026-12-07) — 'A4' = A4 가로 · 'A3' = A3 세로. 둘 다 폭 297mm 라 글자 크기는 같고 A4 는 쪽이 나뉜다.
  //   직원이 인쇄 단추 옆에서 고르면 그 PC 에 기억(이 값은 처음 기본값)
  WEEKLY_PRINT_PAPER: 'A4',

  // ── 용역 관리번호(2026-12-04, v2.26.0) ── [계약연도 2자리]-[번호 3자리], 예: 26-101
  //   RANGES = 번호대 이름 → 시작 번호(크기 SIZE). 번호대 이름 = 분류(projects.category) 또는 WORK_TYPE_BANDS 의 업무 구분.
  //   업무 구분이 WORK_TYPE_BANDS 에 있으면(감리) 분류와 상관없이 그 번호대. 분류가 RANGES 에 없으면(기술지원) 화면에서 고름 —
  //   발주처 이름이 PUBLIC_CLIENT 에 맞으면 PUBLIC_BAND, PRIVATE_CLIENT 에 맞으면 PRIVATE_BAND 를 미리 고름(정규식 글자).
  //   관리자가 직원관리 화면을 열면 DB app_settings.project_no 로 복사된다(번호 받기 함수가 이 값을 씀).
  PROJECT_NO: {
    RANGES: { '사급': 101, '관급': 201, '감리': 301 },
    SIZE: 99,
    WORK_TYPE_BANDS: ['감리'],
    PUBLIC_BAND: '관급',
    PRIVATE_BAND: '사급',
    PUBLIC_CLIENT: '(구청|군청|시청|도청|교육청|광역시|특별시|특별자치|^\\S{1,4}[구군시]$|공사|공단|본부|사업소|학교|진흥원|국방|공공|정부|위원회|관리원)',
    PRIVATE_CLIENT: '(\\(주\\)|㈜|주식회사|\\(유\\)|유한회사|건축|건설|엔지니어링|컨설팅|조합|교회|정사|개발|디앤씨)',
  },

  // ── 과거 용역(공정관리 「과거 용역」 탭, 2026-12-10) ── 2025년까지 계약한 용역 조회 전용 대장
  //   DB project_archive(대장) + projects 중 계약일이 UNTIL 이전이고 관리번호가 있는 건(「시스템 등록」 — 누르면 공정관리 상세).
  //   대장은 공정관리 목록·주간보고·수금관리·내 용역에 섞이지 않는다. 금액·확인 메모 = EDIT_PERM 권한(DB 정책과 같은 키)
  //   2026-12-11(v2.39.0): 「과거 용역」 → 「전체 용역」(대장 + 공정관리 projects 전부), 「전체 프로젝트」 탭 없앰
  PROJECT_ARCHIVE: {
    TAB_LABEL: '전체 용역',
    TAB_SHORT: '전체',                         // 휴대폰 하단 짧은 이름
    TITLE: '전체 용역 대장',
    UNTIL: '2025-12-31',                       // 대장(조회 전용) 범위 끝 — 이 연도까지의 공정관리 등록 건에 SYSTEM_BADGE
    NOTE: '계약한 모든 용역의 대장입니다. 2025년까지는 조회 전용, 2026년부터는 공정관리 프로젝트와 같습니다.',
    SYSTEM_BADGE: '공정관리',                  // 대장 연도(UNTIL 까지)인데 공정관리에 있는 건 표시
    ARCHIVE_BADGE: '대장',
    ARCHIVE_STATUS: '완료',                    // 대장 행의 상태(거르기·엑셀)
    STATUS_LABEL: '상태',
    NO_NUMBER: '번호 없음',                    // 관리번호 없는 공정관리 건
    EDIT_PERM: 'project_archive',
    EXCEL_PREFIX: '전체용역',
    YEAR_ALL: '전체 연도',                     // 연도 고르기 첫 항목
    // 관리팀·관리자 연도 요약(연도를 고를 때만, 그 연도 전체 기준). {y} = 연도, {n} = 건수
    SUM_TITLE: '{y}년 전체 수주',
    SUM_TOTAL: '총 수주액',
    SUM_OTHER: '기타',
    SUM_MISSING: '금액 미입력 {n}건(합계에서 빠짐)',
  },

  // ── 계약방식 · 나라장터 계약번호(2026-12-10, v2.31.0) ── projects · project_archive 의 contract_method · g2b_contract_no
  //   METHODS = DB check 와 같은 값(바꾸려면 DB 제약도). SHOW_CATEGORIES = 등록·수정 칸을 보이는 분류(관급 발주 감리는 분류가 관급)
  //   PARSE = 계약서 PDF 「계약방법」 글자 → 값(정규식 글자, 위에서부터). 나라장터 계약번호 끝 -00 = 최초 계약, -01… = 변경 횟수
  PROJECT_CONTRACT: {
    LABEL: '계약방식',
    G2B_LABEL: '나라장터 계약번호',
    G2B_PLACEHOLDER: '예: R26TA01234567-00',
    METHODS: ['입찰', '수의'],
    COLORS: { '입찰': '#0369a1', '수의': '#64748b' },
    NONE_LABEL: '미상',
    SHOW_CATEGORIES: ['관급', '기술지원'],
    PARSE: [['수의', '수의'], ['입찰', '(경쟁|입찰)']],   // (예전 규칙 — 화면은 아래 PDF 를 씀)
    // 기준(2026-12-10 확정): 입찰 = 입찰공고(공고번호)가 있는 계약 — 공고 후 2인 이상 견적 수의(견적입찰)도 입찰 / 수의 = 공고 없는 1인 견적 수의
    HELP: '입찰 = 공고가 있는 계약(견적입찰 포함) / 수의 = 1인 견적 수의',
    // 계약서 PDF 「계약방법」 → 기본값. 계약서엔 견적입찰도 「수의계약」으로 적혀 있어, 수의계약은 소액 조항 + 금액으로 추정만 하고 「확인 필요」로 표시
    PDF: {
      BID: '(일반|제한|지명)\\s*경쟁|입찰',          // 이 글자면 입찰(확정)
      PRIVATE: '수의',                                 // 이 글자면 아래 추정 + 확인 필요
      SMALL_CLAUSE: '25\\s*조\\s*(①|제?\\s*1\\s*항)\\s*(제\\s*)?5\\s*호',   // 시행령 제25조①5호(소액)
      BID_OVER: 22000000,                              // 소액 조항 + 계약금액(부가세 포함)이 이 값 초과면 입찰(견적입찰 추정), 이하면 수의(1인 견적 추정)
      NOTE_BID: '확인 필요 — 소액수의 {amt}원: 견적입찰로 추정(공고가 있으면 입찰)',
      NOTE_PRIVATE: '확인 필요 — 소액수의 {amt}원: 1인 견적으로 추정(공고가 있었으면 입찰로)',
      NOTE_OTHER: '확인 필요 — 계약서 「수의계약」: 공고가 있었으면 입찰, 없었으면 수의로 골라 주세요',
    },
  },

  // ── 나라장터 계약정보 API(2026-12-10, v2.33.0) ── 공정관리 「나라장터에서 불러오기」 · 미등록 계약 알림
//   서버 = Edge Function g2b-contract(서비스키 = Secret DATA_GO_KR_KEY). 아래 값은 관리자가 화면을 열면 DB app_settings.g2b 로 복사(Sysbar.syncAppSettings).
//   나라장터 기간 조회는 업체 사업자번호로 거를 수 없어, 계약기관 이름 낱말(INSTT_KEYWORDS)로 좁힌 뒤 업체 목록에서 COMPANY_BIZ_NO 를 찾는다.
//   낱말에 걸리지 않는 기관(예: 다른 지역·국가 기관)의 계약은 알림에 안 나옴 — 계약번호 불러오기는 기관과 상관없이 됨.
  G2B: {
    ENABLED: true,
    API_BASE: 'https://apis.data.go.kr/1230000/ao/CntrctInfoService/',
    OP: 'getCntrctInfoListServcPPSSrch',
    INSTT_KEYWORDS: ['부산', '경남', '경상남도', '김해', '양산', '울산', '창원'],
    SCAN_DAYS: 30,                 // 미등록 알림 = 최근 며칠 계약(7일씩 나눠 조회)
    SCAN_EVERY_HOURS: 24,          // 마지막 조회가 이보다 오래면 관리 탭을 열 때 1번 다시 조회
    LOOKUP_PER_HOUR: 120,          // 사람마다 한 시간 계약번호 조회 수
    BUTTON: '🏛 나라장터에서 불러오기',
    NOTE: '조달청 나라장터 계약만 불러옵니다. 자체 조달 기관(한전·코레일·수자원공사·교육청 일부 등) 계약은 나라장터에 없어요 — 계약서 PDF 로 채우거나 직접 입력해 주세요.',
    BANNER: '나라장터 계약 중 시스템에 없는 계약 {n}건',
    SCAN_SCOPE: '계약기관 이름에 {kw} 가 들어간 기관만 살펴봐요',
  },

  PROJECT_STATUS: {
    LIST:     ['진행중', '중지', '완료', '계약취소'],
    COLORS:   { '진행중': '#2563eb', '중지': '#94a3b8', '완료': '#6b7280', '계약취소': '#a8a29e' },
    CANCELED: '계약취소',
    INACTIVE: ['계약취소'],
    NO_DUE:   ['계약취소'],
    // 「계약취소」로 바꾸기·되돌리기 = 이 권한 키만(2026-12-02 — 미수를 수금관리에서 지우는 효과라 돈 관리 권한과 묶음, DB 트리거 projects_cancel_guard_trg 와 같은 키)
    CANCEL_PERM: 'perf',
    // 프로젝트 삭제가 막힐 때 안내(공정관리 → 관리 → 프로젝트 수정 → 삭제). 계약취소 권한이 있으면 뒤에 CANCEL_HINT 를 붙인다
    DELETE_BLOCKED_DOC:   '착수계·준공계 등 서류 발급 이력이 있어 삭제할 수 없습니다.',
    DELETE_BLOCKED_MONEY: '수금·지출 기록이 있어 삭제할 수 없습니다.',
    CANCEL_HINT:    "계약이 취소된 경우 상태를 '계약취소'로 바꿔 주세요.",
    // 권한이 없는 사람에게(「{팀}」 = ADMIN_TEAM_NAME)
    CANCEL_REQUEST: '계약이 취소된 경우 {팀}에 계약취소 처리를 요청하세요.',
    CANCEL_LOCKED:  '계약취소 — 수금관리 권한자만 변경',
    CANCEL_DENIED:  '계약취소 변경은 수금관리 권한이 있는 사람만 할 수 있습니다.',
  },

  // ── 공정관리 외부 PM — 시스템 계정이 없는 담당자(감리 등, 2026-12-11). DB projects.pm_external_name(pm_id 와 둘 중 하나).
  //    계정 기능(참여인원·내 용역 기여도·결재·알림·주간보고 PM 묶음)에는 연결하지 않는다. 표시만 「이름 + EXTERNAL_SUFFIX」.
  PROJECT_PM: {
    EXTERNAL_LABEL:       '외부 인력(이름 직접 입력)',   // PM 고르기 목록 끝 항목
    EXTERNAL_SUFFIX:      '(외부)',                       // 목록·상세·과거 용역·엑셀 표시 = 이름 + 이 글자
    EXTERNAL_PLACEHOLDER: '외부 PM 이름',
    EXTERNAL_NEED:        '외부 PM 이름을 넣어 주세요.',
    EXTERNAL_MAX:         30,                             // DB 제약(projects_pm_external_name_chk)과 같게 — 늘리려면 DB 도
    EXTERNAL_COLOR:       '#64748b',                      // PM 배지 색(직원 색이 없을 때 쓰는 회색 기본색)
  },

  // ── 업무일지 자동 기록 (worklog-ui.js · worklog.html · admin-worklog.html, 2026-12-31) ──
  //   AUTO_FROM = 이 날부터 직접 쓰지 않고, 다른 화면에 남은 기록이 사람·날짜별로 모인다. 비우면('') 예전처럼 직접 쓰는 업무일지.
  //   그 전에 직접 쓴 일지는 지우지 않고 보기만 한다. 관리팀 = ADMIN_TEAM_NAME. DB = docs/worklog-auto/sql.
  WORKLOG: {
    AUTO_FROM: '2027-01-01',
    TEAMS:     ['설계1팀', '설계2팀', '지반팀'],   // 「전체 업무일지」에 나오는 팀 · 초과근무를 입력하는 팀
    LABELS:    { weekly: '주간보고', letter: '공문', doc: '서류', todo: '할 일', overtime: '초과근무', task: '업무', issue: '이슈' },
    DOC_LABELS: { chaksu: '착수계', jungonggye: '준공계' },   // 키 = 서류 키(doc-defs.js)
    OT_START:  '18:30',                          // 초과근무 시작 시각
  },

  // ── 진행현황(용역별) · 타임라인(직원별 · 날짜별) (timeline-ui.js · timeline.html, 2026-12-31) ──
  //   직원은 「프로젝트 대화」에만 쓰고, 여기서는 그 글과 정리된 기록을 날짜순으로 본다. DB = docs/timeline/sql.
  //   KINDS 의 key 는 DB 저장값이라 바꾸지 말 것(이름 label 만 바꿈, 새 종류는 줄 추가).
  TIMELINE: {
    ENABLED:       true,
    PROJECT_LABEL: '진행현황',
    PERSON_LABEL:  '타임라인',     // 업무관리 메뉴·화면 이름(직원별 기록은 WORKLOG.AUTO_FROM 부터 업무일지에서, 여기는 날짜별)
    RAW_LABEL:     '미정리',      // 아직 정리 전인 대화 글
    RECHECK_LABEL: '다시 확인',   // 정리한 뒤 원래 글이 바뀐 줄
    AUTO_LABEL:    '자동',        // 날짜별에만 — 저절로 남는 소식(상태·계약·서류·주요공정 완료)
    KINDS: [
      { key: 'admin',  label: '행정' },
      { key: 'meet',   label: '협의' },
      { key: 'site',   label: '현장' },
      { key: 'design', label: '설계' },
      { key: 'report', label: '보고회' },
    ],
    AWAY_LABELS: { trip: '출장', out: '외근', leave: '휴가' },   // 타임라인에 저절로 들어오는 줄(「오늘 사무실」 상태 · 승인된 휴가)
  },

  // ── 프로젝트 대화 (chat.html · 공정관리 프로젝트 상세 「대화」 탭, 2026-12-12) — 용역(공정관리 프로젝트)마다 대화방 하나 ──
  //   방은 직원 전체 공개(협력업체·비활성 계정 제외). 참여자 = PM + 참여인원. 참여자가 아닌 직원이 글을 쓰면 참여인원에
  //   역할 'chat'(MEMBER_ROLE_LABEL)으로 들어간다 — 이 역할은 「내 프로젝트」·주간보고 입력·프로젝트 수정 권한에 쓰지 않는다.
  //   파일은 Storage 에 올리지 않는다. 데스크탑 앱(DESKTOP_APP_NAME)이 NAS 용역 폴더에 복사하고 대화에는 경로만 남긴다.
  //   NAS 루트·용역 폴더 찾기 규칙은 데스크탑 앱 설정(app.config.json chat)에 있다 — 웹은 경로를 만들지 않는다(docs/chat/desktop-contract.md).
  //   ENABLED = 왼쪽 메뉴·대화 탭·안 읽은 숫자를 보일지. 3.0.0 공개 때 true. false 면 관리자만 chat.html 을 주소로 열어 미리 본다.
  //   관리자가 직원관리 화면을 열면 DB app_settings.chat 으로 복사된다: enabled · push(= ENABLED 이고 PUSH) · preview · due_days.
  CHAT: {
    ENABLED:           true,
    PUSH:              true,           // 공개 뒤 휴대폰 앱 알림을 보낼지(ENABLED 가 false 면 늘 보내지 않음)
    PUSH_PREVIEW:      true,           // 알림에 글 앞부분을 보일지(false = 「○○ 님의 새 메시지」만 — 휴대폰 잠금 화면에 보이므로)
    MENU_LABEL:        '프로젝트 대화',
    LIMITED_CATEGORIES: ['기술지원'],  // 이 분류(projects.category)의 용역 대화는 권한 키 chat_limited(기본 관리자 + 관리팀)만 글쓰기. 읽기는 모든 직원. [] = 제한 없음
    ATTACH:            false,           // 파일 첨부(앱 3.0.0 · NAS 용역 폴더 필요). false = 📎 단추·끌어다 놓기 없이 글만
    ATTACH_SUBDIR:     '주고받은 파일', // NAS 용역 폴더 안 첨부 폴더 이름(데스크탑 앱 설정 attachSubdir 과 같게 — 웹은 안내 문구에만 씀)
    DUE_DAYS:          [7, 1],         // 종료일 며칠 전에 방에 「기한 임박」 소식을 올릴지(하루 1번 예약 실행)
    MEMBER_ROLE_LABEL: '대화 참여',     // 참여인원 역할 'chat' 표시
    MEMBER_ROLE_COLOR: '#0891b2',
    NOTICE_TITLE:      '프로젝트 대화 안내',
    NOTICE_TEXT:       '프로젝트 대화는 회사 업무 기록이며 전 직원·관리자가 볼 수 있습니다.',
    MAX_LEN:           4000,           // DB 제약(chat_messages.body)과 같게 — 늘리려면 DB 도
    PAGE_SIZE:         60,             // 한 번에 읽는 메시지 수(위로 올리면 더 읽음)
    POLL_SECONDS:      60,             // 실시간 연결이 안 될 때 다시 읽는 주기
  },

  // ── 발주처 약칭 · 용역 폴더 이름(2026-12-29, v2.56.0) ── 폴더 이름 = {관리번호}{SEP}{약칭}{SEP}{용역명 앞 NAME_MAX 자}
  //   이름은 DB 함수 project_folder_name 한 곳에서만 만든다(화면은 project_folder_names 로 받아 보여 주기만). SEP·NAME_MAX 는 관리자가 직원관리 화면을 열면
  //   DB app_settings.project_folder 로 복사된다(번호대 PROJECT_NO 와 같은 방식). 폴더를 찾을 때는 이름 전체가 아니라 「{관리번호}{SEP}」로 시작하는 것을 찾는다.
  PROJECT_FOLDER: {
    SEP: '_',
    NAME_MAX: 40,                               // 폴더에 쓰는 용역명 길이(전체 이름은 시스템에 그대로)
    SHORT_MAX: 20,                              // 약칭 길이 = DB 제약(projects_client_short_chk)과 같게 — 늘리려면 DB 도
    SHORT_LABEL: '발주처 약칭',
    SHORT_PLACEHOLDER: '폴더 이름에 쓸 짧은 이름',
    SHORT_EMPTY: '비워 두면 폴더 이름에서 빠져요',
    SHORT_USED: '예전 약칭',                    // 추천 단추 앞 글자
    PREVIEW_LABEL: '폴더 이름',
    NO_NUMBER: '(번호)',                        // 등록 전 미리보기의 번호 자리
    NEED_NUMBER: '관리번호 부여 후 만들 수 있어요',
    COPY: '폴더 이름 복사',
    COPIED: '복사했어요',
    BULK_BUTTON: '발주처 약칭 일괄 입력',
    // 표기만 다른 같은 발주처 찾기(추천에만 씀 — 자동으로 넣지 않음). 위에서부터 [정규식 글자, 바꿀 글자]
    SIMILAR: [['^\\S+(특별시|광역시|특별자치시|특별자치도|도)\\s+', ''], ['\\(주\\)|㈜|주식회사|\\(유\\)|유한회사', ''], ['\\s+', ''], ['청$', '']],
  },

  // ── 서류작성 (상위 메뉴 docs.html — 공문 · 준공사진 · 착수계, 2026-11-30) ──────
  // 서식 HWPX 는 저장소에 두지 않고 TEMPLATE_BUCKET 에 올린다. 착수계는 우리 회사 전용 서류라 회사명·주소·연락처·결재란·대표이사는
  // 서식 HWPX 안에 글자로 들어 있다(여기 두지 않음). 보유 면허 목록·문서번호 접두어는 doc-defs.js.
  DOCS: {
    TEMPLATE_BUCKET: 'doc-templates',   // 서식 HWPX (비공개)
    SEAL_BUCKET:     'seals',           // 회사 도장 이미지 (비공개)
    ENGINEER_BUCKET: 'engineer-files',  // 기술자 도장·자격증 사본 이미지 (비공개)
    SIGNED_URL_SECONDS: 60,             // 이미지 미리보기 주소 유효 시간(초)
    IMAGE_MAX_MB:    5,                 // 올릴 수 있는 이미지 크기(PNG·JPG)
    EQUIPMENT_UNIT:  '대',               // 장비 수량 단위 기본값
    // 공문·준공사진 기본 허용 팀(권한 키 docs_letter · docs_photo 의 부서 기본값). null = TEAMS 전체. 관리팀(ADMIN_TEAM_NAME)은 늘 포함.
    //   착수계·계약서류(docs_chaksu · docs_contract)는 관리팀만. 관리자가 직원관리 화면을 열면 DB(app_settings.doc_writer_teams)로 복사된다.
    //   사람·부서별 예외는 시스템 → 권한 탭에서.
    WRITER_TEAMS:    null,
  },

  // ── 서류작성(docs.html) → 준공사진 생성기 (2026-11-09) ──────
  // 처음 열 때(최근 입력값이 없을 때)의 기본값만. 엔진(tools/jungong/engine.py)은 고치지 않는다.
  // DEFAULT_DATE 를 비우면 이번 달(예: 2026. 11.)
  JUNGONG: {
    DEFAULT_AUTHORITY: '부산광역시 연제구',   // 발주처 기본값(로고 목록에 있는 이름이면 로고 자동 연결)
    DEFAULT_DATE:      '',                  // 표지 표기 년월
  },

  // ── 로그인 정책 (화면 안내·검사 기준. 서버 함수와 Supabase Auth 최소 길이도 같은 값으로 맞춘다) ──
  // 직원관리 화면(admin)을 열 때 DB(auth_policy)로 복사되어 서버 함수도 같은 규칙을 쓴다.
  AUTH_POLICY: {
    PASSWORD_MIN_LENGTH: 8,            // 비밀번호 최소 길이 (8 미만으로 내려도 서버는 8을 지킨다)
    LOGIN_ID_MIN: 4,                   // 로그인 아이디 길이 (영문 소문자·숫자)
    LOGIN_ID_MAX: 20,
    LOGIN_ID_REQUIRE_LETTER: true,     // 영문 1자 이상 필수 (숫자만 쓰면 휴대폰 번호와 구분이 안 됨)
    LOGIN_ID_RESERVED: ['admin', 'root', 'test', 'manager', 'payroll'], // 쓸 수 없는 아이디
  },
  MOBILE_MAX_WIDTH: 768,              // 모바일 판별 기준 폭(px) — 이하일 때 모바일 처리

  // ── 홈 대시보드 날씨 (Edge Function weather — 기상청 단기예보) ────────
  //   nx·ny = 기상청 격자 좌표(위경도 → 격자 변환). 사무실 = 부산 연제구 거제동 → 98, 76.
  //   다른 회사에 납품하면 사무실 위치의 격자로 바꾼다. 서비스키는 Supabase Secret(docs/home-dashboard-keys.md).
  WEATHER: { label: '부산 연제구', nx: 98, ny: 76 },

  // ── 홈 「오늘 사무실」 (office-view.js, v2.54.0) ────────────────────
  //   자리 배치(방·책상·직원 연결) = DB office_layouts, 근무시간 = DB app_settings.work_hours(회사 기본), 직원별 = 직원관리 「근무시간」.
  OFFICE_VIEW: {
    ENABLED: true,
    SHOW_ON: ['app', 'mobile'],   // 앱 + 휴대폰(팀별 목록). app = 관보ERP 같은 앱 셸 안, mobile = MOBILE_MAX_WIDTH 이하, web = 그 밖의 PC 웹
    STAGE:   'all',            // manage = 홈 관리 권한(home_manage)만, all = 내부 직원 전체
  },

  // 데스크탑 앱의 「파일」(파일 탐색기 열기): 'manage' = 관리포털 권한이 있는 사람만, 'all' = 전체
  DESK_FILES: 'manage',

  // ── 홈 대시보드 (home-dashboard/ — 인사말·날씨·일정·공지·투표 카드, v3.0.0) ──
  //   값의 뜻은 OFFICE_VIEW 와 같다. PC 웹 홈은 예전 그대로 둔다(2026-12-15 결정) → SHOW_ON 에 'web' 을 넣지 않는다.
  //   「오늘 사무실」이 같이 보이는 화면에서는 같은 내용인 「오늘」 카드를 숨긴다.
  //   2026-12-31 꺼 둠 — 첫 화면은 「오늘 사무실」 · 공지 · 달력만(false 면 모듈 파일도 불러오지 않음).
  HOME_DASHBOARD: {
    ENABLED: false,
    SHOW_ON: ['app', 'mobile'],
    STAGE:   'all',
  },

  // ── 오류 안내 문구 ────────────────────────────────────────────
  // Sysbar.showError / Sysbar.writeFailed 가 쓰는 공통 문구.
  // 쓰기 실패(주로 RLS 차단) 시 사용자에게 보이는 텍스트라 여기서 관리한다.
  ERROR_TITLE:      '처리하지 못했습니다',
  ERROR_PERMISSION: '권한이 없습니다. 관리자에게 문의해 주세요.',
  ERROR_GENERIC:    '처리 중 오류가 발생했습니다.',
  ERROR_NO_ROWS:    '대상을 찾을 수 없거나 권한이 없어 변경되지 않았습니다.',

  // ── 팀 목록·색상 (Teams) ─────────────────────────────────────
  // 팀 구성·색상·정렬 순서를 한곳에서 관리한다(배열 순서 = 화면 정렬·범례 순서).
  // 참조: leave.html(팀 캘린더 칩·범례·정렬), home.html(연차 현황 칩).
  // name 은 teams 테이블의 팀명(name)과 정확히 일치해야 한다.
  // 호환 값 TEAM_COLORS(이름→색)·TEAM_NAMES(순서대로 이름)는 이 배열에서 자동으로 만든다(파일 끝) — 손대지 말 것.
  TEAMS: [
    { name: '설계1팀', color: '#2563eb' },
    { name: '설계2팀', color: '#059669' },
    { name: '지반팀',  color: '#d97706' },
    { name: '관리팀',  color: '#7c3aed' },
  ],
  TEAM_COLOR_DEFAULT: '#94a3b8',  // 매핑에 없는 팀 / 팀 미배정 직원의 색상

  // ── 연차 캘린더 (leave.html) ──────────────────────────────────
  // 하루 셀에 연차자 칩을 몇 명까지 보일지 / 어떻게 배치할지
  LEAVE_CALENDAR_MAX_VISIBLE:     null,  // null = 전원 표시, 숫자 N = N명 초과분을 '+N'으로 접기
  LEAVE_CALENDAR_CHIP_COLUMNS:    1,     // 칩 배치 열 수 (1 또는 2). 모바일에서는 폭 부족으로 항상 1열
  LEAVE_CALENDAR_CELL_MIN_HEIGHT: 62,    // 월간 캘린더 날짜 칸 최소 높이(px). 인원이 많으면 자동으로 늘어남
  // 연차관리 화면 자동 새로 읽기(2026-12-01): 화면이 보일 때만, 이 주기(초)마다 최근 연차 신청 + 결재 숫자만 다시 읽는다.
  //   직원·팀·감사 기록·휴가 계획은 화면을 열 때·탭을 바꿀 때·저장 직후에만 읽는다.
  LEAVE_POLL_SECONDS: 120,
  LEAVE_POLL_RECENT_DAYS: 90,           // 주기마다 다시 읽는 연차 신청 범위 — 끝나는 날 또는 신청한 날이 이 일수 안
  LEAVE_CALENDAR_NAME_MAX_CHARS:  3,     // 모바일 칩 이름 절단 글자수. null = 절단 없음

  // 휴가 바(막대) 길이 — 반차 기준 시간이 회사마다 다르므로 '시간' 을 키로 매핑한다.
  LEAVE_DAY_HOURS: 8,                    // 1일(연차 1개) 기준 근무시간. days 값 → 시간 환산에 사용
  LEAVE_BAR_WIDTH: { '8':'100%', '6':'75%', '4':'50%', '2':'33%' },   // 시간 → 캘린더 바 가로 길이
  LEAVE_BAR_LABEL: { '8':'연차', '6':'3/4일', '4':'반차', '2':'반반차' }, // 시간 → 범례에 표시할 휴가 종류명
  LEAVE_BAR_TAG:   { '6':'6H', '4':'4H', '2':'2H' },                  // 시간 → 캘린더 칩 이름 뒤 표시할 태그. 맵에 없으면 태그 없이 이름만
  LEAVE_BAR_MIN_WIDTH: 0,                // 바 최소 폭(px). 0 = 제한 없음(길이 차등을 그대로 살림)
  LEAVE_CALENDAR_MAX_WIDTH: 1080,        // 캘린더 화면 전용 최대 폭(px). 모바일에서는 미적용

  // ── 연차 사용 확인서(PDF) ─────────────────────────────────────
  // 연차관리 「신청 내역」·「확인서 발급」. 내용은 DB leave_cert_issue 가 만들고 여기 값은 번호 모양과 문구만 정한다.
  //   {종류} = 연차·공가 / {회사} = COMPANY_KO / {이름} {기간} {번호} = 파일 이름에 쓰는 값. 직인은 서류작성에 등록한 회사 직인.
  LEAVE_CERT: {
    NO_PREFIX:  '연차',                  // 발급번호 앞 글자 → 연차-2027-001 (바꾸면 다음 발급부터)
    NO_PAD:     3,                       // 번호 자릿수
    TITLE:      '{종류} 사용 확인서',
    CLOSING:    '위와 같이 {종류}를 사용하였음을 확인합니다.',
    SENDER:     '{회사} 대표이사',
    FILE:       '{종류}사용확인서_{이름}_{기간}',
    NO_REASON:  '기재 없음',             // 신청할 때 사유를 안 적은 건
    NO_RECORD:  '전산 결재기록 없음',    // 승인은 됐지만 결재 기록이 남아 있지 않은 건
    NO_FIRST:   '해당 없음',             // 모음 확인서에서 1차 승인 없이 최종 승인된 건(한 해 모두 없으면 칸 자체를 뺌)
    ADMIN_NAME: '관리자 계정',           // 관리자 계정이 1차 승인한 건의 결재자 표시. '' = 그 계정의 이름·직급 그대로
    FINAL_NAME: '관리부',                // 최종 승인 결재자 표시(누가 승인했든 이 이름). '' = 승인한 사람 이름·직급
  },

  // ── 전자계약 (서류작성 → 전자계약, sign.html · verify.html, 2027-01-01) ──────
  //   {번호}{쪽}{전체}{회사} 는 자동으로 바뀐다. 보내는 메일 주소·허용 홈페이지·하루 상한은 DB 표 esign_settings.
  //   NO_PREFIX ~ TEL 은 관리자가 직원관리 화면을 열면 DB(app_settings.esign)로 복사되어 번호와 메일에 쓰인다.
  ESIGN: {
    ENABLED:    true,                    // false = 메뉴를 숨김
    FUNCTION:   'esign',
    NO_PREFIX:  '전자',                  // 계약 번호 앞 글자 → 전자-2027-001
    NO_PAD:     3,
    DEPT:       '관리부',                // 메일과 서명 화면의 문의처
    TEL:        '051) 853-2633',
    DAYS:       14,                      // 회신 기한 기본값(일)
    STAMP_TAX:  10000000,                // 이 금액을 넘으면 인지세 확인 안내
    GRADES: [                            // 서명 등급. ON 을 켜려면 서버(Edge Function esign · DB esign_save)도 함께 만들어야 한다
      { key: 'basic',    label: '기본',       desc: '이메일 번호로 확인',           ON: true },
      { key: 'identity', label: '본인인증',   desc: '카카오·네이버·토스 인증서',    ON: false },
      { key: 'corp',     label: '법인 인증서', desc: '회사 명의 공동인증서',         ON: false },
    ],
    FOOTER:     '{번호} · {쪽}/{전체} · 이 계약은 보낸 회사가 회신을 확인한 때 성립합니다.',
    DRAFT_MARK: '회신 전 · 효력 없음',
    VERIFY_TEXT: '홈페이지의 「계약서 확인」(kwanboeng.com/verify.html)에 파일을 넣으면 원본인지 알 수 있습니다.',
    // 개인정보 국외 보관 안내(업체를 바꾸면 여기와 privacy.html 을 같이)
    OVERSEAS: [
      { name: 'Supabase Pte. Ltd.', country: '호주(시드니)', what: '계약서와 서류, 기록 보관', contact: 'privacy@supabase.com' },
      { name: 'Plus Five Five, Inc. (Resend)', country: '미국', what: '안내 메일 전달', contact: 'support@resend.com' },
    ],
  },

  // ── 비품관리 결제수단 ─────────────────────────────────────────
  // worklog.html 비품관리 탭의 결제수단 드롭다운 (식대카드 역산 집계용)
  PAYMENT_METHODS: ['식대카드(유현수)','식대카드(이규민)','식대카드(이다빈)','식대카드(이창환)','법인카드','현금'],

  // ── 시스템 내부 링크 ──────────────────────────────────────────
  HOME_URL: 'home.html',
  INDEX_URL: 'index.html',  // 회사 홈페이지

  // ── 홈페이지 문의 (contact.html → Edge Function contact-inquiry) ─────
  //   받는 메일·하루 상한·보관 일수는 DB 표 contact_settings 에 있다(공개 파일인 여기 적지 않음).
  //   PAGES = 이 페이지에서 「문의하기」를 누르고 오면 그 분야가 미리 골라진다.
  CONTACT: {
    URL:         'contact.html',
    PRIVACY_URL: 'privacy.html',
    FUNCTION:    'contact-inquiry',
    TOPICS: [
      { key: 'permit',      label: '개발행위허가',         PAGES: ['service-permit.html', 'service-development.html', 'guide-permit.html'] },
      { key: 'underground', label: '지하안전평가·지반',    PAGES: ['service-geotech.html', 'guide-underground.html'] },
      { key: 'design',      label: '토목설계',             PAGES: ['service-design.html'] },
      { key: 'repair',      label: '옹벽·보수보강 설계',   PAGES: ['guide-repair.html'] },
      { key: 'survey',      label: '측량',                 PAGES: ['service-survey.html'] },
      { key: 'cm',          label: '감리',                 PAGES: ['service-cm.html'] },
      { key: 'water',       label: '상수도',               PAGES: ['service-utility.html'] },
      { key: 'etc',         label: '그 밖의 모든 문의',    PAGES: [] },
    ],
  },

  // ── 비회원 둘러보기 (guest.html, 2026-10-26) ──────────────────────
  // 홈페이지 로그인 창의 둘러보기 카드 → 메뉴 구조만 보여 준다. 어떤 메뉴를 눌러도 권한 없음 안내(데이터·서버 호출 없음).
  GUEST: {
    ENABLED: true,             // false = 로그인 창에 둘러보기 카드 대신 보안 안내를 그리고, guest.html 은 홈페이지로 보낸다
    HIDDEN_MENUS: ['admin', 'docs'],   // 비회원에게 숨길 상위 메뉴 key (sysbar.js SYS_MENUS 의 key). 서류작성은 회사 전용 서류라 숨김
    // 홈페이지 로그인 창 「둘러보기」 카드의 칩·설명 문구 (2026-10-26). key = sysbar.js SYS_MENUS 의 key — HIDDEN_MENUS 에 든 메뉴는 빠진다.
    //   index.html 은 sysbar.js 를 불러오지 않으므로(공개 홈페이지에 시스템 화면 CSS·스크립트를 넣지 않음) 여기 둔다. 메뉴를 바꾸면 sysbar.js 와 함께.
    //   label = 칩 글자, desc = 설명 문구에 쓸 이름(없으면 label). 칩은 장식이라 눌러도 개별 이동 없음(카드 전체가 guest.html 링크)
    CARD_MENUS: [
      { key: 'project', icon: '📊', label: '공정관리' },
      { key: 'leave',   icon: '📅', label: '연차관리' },
      { key: 'worklog', icon: '📝', label: '업무관리' },
      { key: 'me',      icon: '👤', label: '내 정보', desc: '급여명세서' },
    ],
  },

  // ── 급여명세서 (admin-payroll.html / payslip.html) ─────────────
  // 회사명·연락처·주소는 위 회사 정보·연락처 값을 그대로 쓴다.
  PAYROLL: {
    PAY_DAY:          9,              // 급여 지급일(일)
    PAY_MONTH_OFFSET: 1,              // 귀속월 기준 지급월 (1 = 다음 달 지급)
    MAIL_FROM_NAME:    '',            // 알림 메일 발신자 이름. 비우면 COMPANY_SHORT + ' 급여'
    MAIL_FROM_ADDRESS: 'payroll@kwanboeng.com', // 알림 메일 발신 주소 (Resend 인증 도메인이어야 함)
                                      // 회신 주소는 EMAIL_CONTRACT 를 쓴다. 급여 화면을 열 때 이 값들이 DB(payroll_mail_settings)로 복사된다.
    AUTO_SEND:        false,          // 알림 메일 자동 발송(지급일 09:00). false = 관리자가 [알림 메일 발송]을 눌러야만 발송
                                      // true 로 켤 때는 DB 예약 작업도 함께 등록해야 한다(운영 문서 참고)
    SLIP_PAGE:        'payslip.html', // 직원용 명세서 페이지
    // 급여명세서 본인 확인 — 급여 화면을 열 때 DB(payroll_mail_settings)로 복사되어 서버가 쓴다
    // 2026-11-03 부터 확인 방법 = 계정 비밀번호 다시 입력(5번 틀리면 로그아웃). 아래 MAX_FAILS·LOCK_MINUTES 는 예전 생년월일 확인용(정리 후보)
    SLIP_VERIFY_MAX_FAILS:      5,      // 연속으로 이만큼 틀리면 잠금
    SLIP_VERIFY_LOCK_MINUTES:   10,     // 잠금 시간(분) — 급여관리 → 설정 → 변경 기록에서 바로 해제할 수도 있다
    SLIP_VERIFY_UNLOCK_MINUTES: 10,     // 확인 후 명세서를 볼 수 있는 시간(분). 창을 닫거나 로그아웃하면 바로 다시 잠김
    LEAVER_VIEW_MONTHS: 3,            // 퇴사자가 퇴사일 이후 본인 명세서를 볼 수 있는 개월 수 (0 = 퇴사일 당일까지)
                                      // 기간 안에는 알림 메일도 받는다. 급여 화면을 열 때 DB(payroll_mail_settings)로 복사된다.
    TYPE_LABELS:      { pay: '지급용', report: '신고용' },
    // ── 급여 열람 기록 (DB payroll_access_logs — 누가·언제·누구의 몇 월분을·무엇을 했는지. 조회는 admin 만, 수정·삭제 불가) ──
    //   급여관리 화면 [열람 기록] 탭(admin 에게만 보임)의 문구 · 기록 종류 이름 · 엑셀 파일명. 키(행동 코드)는 DB 값이라 바꾸지 말 것.
    ACCESS_LOG: {
      TAB_LABEL:     '열람 기록',
      TITLE:         '급여 열람 기록',
      NOTE:          '누가 언제 누구의 몇 월분 급여를 보거나 내려받았는지 남은 기록입니다. 기록은 누구도 수정·삭제할 수 없고 자동으로 지워지지 않습니다.',
      ACTIONS: {
        run_view:       '급여대장 열람',
        slip_view:      '명세서 열람(관리)',
        excel_download: '엑셀 내려받기',
        confirm:        '확정',
        unconfirm:      '확정 취소',
        mail_send:      '알림 메일 일괄 발송',
        self_slip_view: '본인 명세서 열람',
      },
      EXCEL_KINDS:   { ledger_month: '급여대장(월)', ledger_year: '급여대장(연간)', transfer: '송금내역' },
      DEDUP_SECONDS: 60,                                        // 같은 열람 기록을 이 시간(초) 안에 다시 남기지 않음 (0 = 끔)
      DEDUP_ACTIONS: ['run_view', 'slip_view', 'self_slip_view'], // 중복 방지 대상(내려받기·발송은 매번 남김)
      DEFAULT_DAYS:  30,                                        // 화면을 열 때 기간 필터(최근 N일)
      EXCEL_FILE:    '급여_열람기록_{FROM}_{TO}',                 // 기록 엑셀 파일명 (.xlsx 자동)
    },
    // 급여대장 엑셀 내려받기 ({YYYY} {YY} {MM} {TYPE} {COMPANY} {STATUS} 치환)
    EXCEL_FILE_MONTH:   '급여_{YYYY}-{MM}',      // 이번 달 파일명 (.xlsx 자동)
    EXCEL_FILE_YEAR:    '급여_{YYYY}',           // 연간 파일명
    EXCEL_DRAFT_SUFFIX: '_작성중',               // 작성중 묶음이 하나라도 있으면 파일명 끝에 붙임
    EXCEL_SHEET_NAME:   '{YY}.{MM} {TYPE}',      // 시트 이름 (예: 26.08 지급)
    EXCEL_SHEET_TYPE:   { pay: '지급', report: '신고' },
    EXCEL_TITLE:        '{COMPANY} {YYYY}년 {MM}월 급여대장 ({TYPE}) — {STATUS}', // 시트 1행 제목
    // 편집 표 참고 표시 대상 항목명 (payroll_items.name 과 일치해야 함)
    REF_REPORT_ITEM:   '보고회수당',   // 보고회·위원회 횟수 표시 + '산출방법 채우기' 대상
    REF_OVERTIME_ITEM: '연장근로수당', // 초과근무 시간 표시 (참고만, 자동 입력 없음)
    ALLOWANCE_EVENT_TYPES: ['보고회', '위원회'], // 월별수당·보고회 횟수 집계 대상 일정 유형
    // ── 급여 송금내역 (급여 편집 탭 [📥 엑셀] → 송금내역) ──
    // 은행 업로드용 .xls(비밀번호 없음) / 보관용 .xlsx(비밀번호) 중 골라 내려받는다. 확정된 지급용 묶음만.
    TRANSFER_TITLE:        '급 여  송 금 내 역',         // A1 제목 (원본 글자 그대로)
    TRANSFER_FILE:         '급여송금내역_{YYYY}-{MM}',   // 파일명 (.xls / .xlsx 자동)
    TRANSFER_DEPOSITOR:    { pay: '관보급여', travel: '관보출장비' }, // 입금자명 기본값 (급여·퇴직금 적립 등 = pay)
    // 하단 4줄 — 원본 글자 그대로(자동 띄어쓰기 없음). col = 엑셀 열. 데이터·합계 아래 한 줄 띄우고 차례로 쓴다.
    TRANSFER_FOOTER: [
      { col: 'B', text: '부산광역시  연제구  거제대로 270' },
      { col: 'B', text: '㈜ 관 보 종 합 기 술 단' },
      { col: 'B', text: '대 표 이 사  강   호   갑   (인)' },
      { col: 'C', text: '6 0 4  -  8 1  -  2 9 0 1 7' },
    ],
    MAIN_BANK_CODE:        '032',           // 주거래은행 — 요약에서 따로 집계 (H12 '부산(n)')
    BANK_ORDER: ['032', '020', '004', '092', '090', '081', '011'], // 송금내역 은행 묶음 순서. 목록에 없는 은행은 뒤에 코드순
    RETIREMENT_ITEM:       '퇴직금',        // 퇴직금 적립 기본 금액 = 그 달 명세서의 이 공제 항목 합계
    BANKS: [                                // 송금 계좌 은행 선택 목록 (코드 · 표시 이름)
      { code: '032', name: '부산' },   { code: '039', name: '경남' },   { code: '004', name: '국민' },
      { code: '020', name: '우리' },   { code: '088', name: '신한' },   { code: '081', name: '하나' },
      { code: '011', name: '농협' },   { code: '012', name: '지역농축협' }, { code: '003', name: '기업' },
      { code: '002', name: '산업' },   { code: '007', name: '수협' },   { code: '023', name: 'SC제일' },
      { code: '027', name: '씨티' },   { code: '031', name: 'iM뱅크(대구)' }, { code: '034', name: '광주' },
      { code: '035', name: '제주' },   { code: '037', name: '전북' },   { code: '045', name: '새마을금고' },
      { code: '048', name: '신협' },   { code: '050', name: '저축은행' }, { code: '071', name: '우체국' },
      { code: '089', name: '케이뱅크' }, { code: '090', name: '카카오뱅크' }, { code: '092', name: '토스뱅크' },
    ],
  },

  // ── 휴대폰 앱(PWA — 홈 화면 설치 + 연차 결재 알림, 2026-11-16) ──────────────
  //   manifest.webmanifest 와 아이콘은 이 값으로 tools/build_pwa.py 가 만든다(손으로 고치지 말 것 — 값을 바꾸면 스크립트를 다시 실행).
  //   서비스워커(sw.js)는 앱 모양 유지용 — 화면 HTML·sysbar.js·config.js 사본만 두고 데이터·급여·로그인은 저장하지 않는다.
  PWA: {
    ENABLED:          true,        // false = 설치 안내·알림 켜기를 보이지 않는다(서비스워커는 SW_ENABLED 로 따로)
    SW_ENABLED:       true,        // 비상 스위치 — false 로 배포하면 모든 기기에서 서비스워커가 스스로 해제되고 저장분도 지운다
    NAME:             '관보종합기술단 종합정보시스템',   // 휴대폰 앱 이름(2026-11-25 데스크탑 앱은 「관보ERP」 로 바뀜 — 휴대폰 앱 이름은 그대로 둠)
    SHORT_NAME:       '관보종합기술단',                 // 홈 화면 아이콘 아래 이름
    THEME_COLOR:      '',          // 비우면 COLOR_PRIMARY (휴대폰 상단 막대 색과 같음)
    BACKGROUND_COLOR: '#ffffff',   // 앱을 열 때 잠깐 보이는 바탕색
    START_URL:        'home.html',
    DISPLAY:          'standalone',
    ICONS: {                       // 원본 = desktop-app/branding/icon.png (1024px)
      ICON_192:     'assets/pwa/icon-192.png',
      ICON_512:     'assets/pwa/icon-512.png',
      MASKABLE_512: 'assets/pwa/maskable-512.png',   // 안드로이드 둥근 아이콘용(안전 여백 포함)
      APPLE_TOUCH:  'assets/pwa/apple-touch-icon.png', // 아이폰 홈 화면 180px
    },
    MANIFEST:         'manifest.webmanifest',
    // 웹 푸시 VAPID 공개키(공개해도 되는 값 — 비밀키는 Supabase Vault 에만 있다. 키를 바꾸면 모든 기기가 알림을 다시 켜야 한다)
    PUSH_PUBLIC_KEY:  'BGJjOsg_KXYwivDTa9GAW7TbDZFB9lgNfSe6myJ2jBoBFkStLRE-BqLKX7vJHlFqJ4XuXZ0jBdrYyvHb0KnGKRY',
    PUSH_FUNCTION:    'leave-push', // 알림을 보내는 Edge Function 이름
    DESKTOP_APP_URL:  'desktop/',  // PC 브라우저에는 앱 설치 대신 데스크탑 앱 안내
    // ── 안드로이드 앱(TWA, 2026-11-16) — PWA 를 감싼 내부 배포 APK. 자세한 빌드는 저장소 밖 android-app/BUILD.md ──
    HOST:             'kwanboeng.com',       // TWA 가 신뢰하는 도메인(.well-known/assetlinks.json 과 같아야 함)
    ANDROID_PACKAGE:  'com.kwanboeng.app',   // APK 패키지 이름(assetlinks.json·twa-manifest.json 과 같아야 함)
    INSTALL_PAGE:     'app/',                // 안드로이드 「앱 설치」가 여는 APK 안내 페이지(없으면 PWA 설치 안내)
  },

  // ── 시스템 화면 (admin-system.html — 사용량·백업 상태) ──────────────
  //   요금제 한도는 화면 막대의 기준값일 뿐, 실제 한도는 Supabase 요금제를 따른다(요금제를 바꾸면 여기도 맞춘다).
  //   Supabase 대시보드 주소는 SUPABASE_URL 의 프로젝트 ref 로 화면이 만든다(여기 적지 않음).
  SYSTEM: {
    PLAN_NAME:         '무료',
    DB_LIMIT_MB:       500,   // DB 용량 한도
    STORAGE_LIMIT_MB:  1024,  // 파일(Storage) 용량 한도
    FILE_MAX_MB:       50,    // 파일 하나 최대 크기 (안내용)
    EGRESS_LIMIT_GB:   5,     // 한 달 내려받기 한도 — 이 화면에서 조회 불가, 안내용
    BACKUP_ALERT_DAYS: 3,     // 마지막 성공 백업이 이 일수보다 오래되면 경고. 사무실 PC 백업 config.ps1 의 AlertDays 와 같게
    // 「홈페이지 방문자」 카드(v2.50.0) — 숫자는 Edge Function site-visits 가 GA4 에서 받는다.
    //   GA4 속성 ID·서비스 계정 키는 여기 적지 않는다(Supabase Secret GA4_PROPERTY_ID · GA4_SA_JSON).
    VISITS: {
      ENABLED:     true,         // false = 카드도 서버 호출도 없음
      REPORT_URL:  'https://analytics.google.com/analytics/web/#/a411970835p558922515/reports/intelligenthome',   // 「GA4에서 자세히 보기」
      GAMES_LABEL: '체험하기',   // /games/ 방문을 부르는 이름
      PAGE_NAMES: {              // 많이 본 페이지 이름(site-profile.json 공개 페이지) — 없는 경로는 경로 그대로 보임
        '/':                          '첫 화면',
        '/service-permit.html':       '개발행위허가',
        '/service-development.html':  '민간개발사업 인허가',
        '/service-survey.html':       '측량·드론측량',
        '/service-geotech.html':      '지하안전평가·지반',
        '/service-design.html':       '토목설계',
        '/service-cm.html':           '건설사업관리(감리)',
        '/service-utility.html':      '상수도관망 관리',
        '/guide-permit.html':         '개발행위허가 기준 안내',
        '/guide-underground.html':    '지하안전평가 안내',
        '/guide-repair.html':         '보수·보강 설계 의뢰 안내',
        '/contact.html':              '문의하기',
        '/privacy.html':              '개인정보 처리방침',
        '/videos/':                   '토목 영상',
        '/games/':                    '체험하기 첫 화면',
        '/games/drone-survey.html':   '체험하기 · 드론 측량',
        '/games/shoring.html':        '체험하기 · 흙막이 굴착',
        '/games/retaining-wall.html': '체험하기 · 옹벽 설계',
        '/games/boring.html':         '체험하기 · 시추 조사',
        '/games/earthwork.html':      '체험하기 · 토공량 산정',
        '/games/bridge.html':         '체험하기 · 교량 건설',
      },
    },
  },

  // ── 입찰관리 (admin-bid.html, v2.34.0) — 화면 표시 값만 ───────────────
  //   회사 값(보유 면허 · 지역 · 금액 범위 · 키워드 · 하한율 가정값 · 알림 시각)은 DB bid_settings · bid_entities(화면 「설정」 탭)에만 둔다.
  BID: {
    FUNCTION: 'bid-collect',                                   // 수집·알림 Edge Function
    SOURCE_PRIORITY: ['g2b', 'lh', 'dapa', 'kogas', 'kwater', 'std', 'manual'], // 같은 공고번호가 두 출처에 있으면 앞 출처로 보임
    SOURCE_COLORS: { g2b: '#2563eb', lh: '#059669', dapa: '#4d7c0f', kogas: '#ea580c', kwater: '#0891b2', std: '#7c3aed', manual: '#64748b' },
    LOOKUP_SOURCES: ['g2b', 'lh', 'kogas'],                     // 「직접 등록」에서 공고번호로 찾을 수 있는 출처
    SKIP_REASONS: ['면허·자격 없음', '지역 제한', '금액 범위 밖', '업무 무관', '일정 안 맞음', '인력 부족', '수익성 낮음', '기타'],
    LOAD_PAST_DAYS: 30,                                        // 목록에 읽어 두는 지난 공고(투찰마감 기준 일수)
    NEW_HOURS: 24,                                             // 「새 공고」 = 처음 받은 지 이 시간 안 + 검토 전
    GOLAE_DAYS: 14,                                            // 고래 대조 기본 기간(개찰일 기준 최근 N일)
    JUDGE_PART_SIZE: 250,                                      // 설정 저장 뒤 다시 판정 — 한 번에 판정할 공고 수(조각 하나 약 1~2초, 서버 제한 8초 안)
    // 공고번호 모양 → 출처 추정(고래 대조 원인 추정용, 위에서부터 첫 일치). source 'manual' = API 없는 기관(label 로 표시)
    NUMBER_PATTERNS: [
      { re: '^R\\d{2}BK', source: 'g2b' }, { re: '^\\d{11}$', source: 'g2b' },
      { re: '^B5\\d{8,}', source: 'kwater' },
      { re: '^2\\d{6}-\\d{2}$', source: 'lh' },
      { re: '^9\\d{6}-\\d{2}$', source: 'manual', label: '한국철도공사(API 없음)' },
      { re: '^E0\\d{8}', source: 'manual', label: '한전·발전사(API 없음)' },
      { re: '^(E2|K2)\\d', source: 'manual', label: '한국수력원자력(API 없음)' },
      { re: '^\\d{9}$', source: 'manual', label: '한국도로공사(API 없음)' },
      { re: '^\\d{10}$', source: 'kogas' },
      { re: '^\\d{4}-\\d{2}-\\d{6}', source: 'manual', label: '국가철도공단(API 없음)' },
      { re: '^(SDF|D2B|[A-Z]{2,3}\\d{4})', source: 'dapa' },
    ],
  },

};

// ── 팀 목록(TEAMS) → 호환 값 자동 생성 (손대지 말 것. 팀을 바꾸려면 위 TEAMS 만 고친다) ──
//   TEAM_COLORS : { 팀명: 색 } (배열 순서 보존 — 범례·정렬 순서가 TEAMS 순서를 따른다)
//   TEAM_NAMES  : [ 팀명… ] (TEAMS 순서. leave.html 정렬 순서 등에 쓰인다)
(function (c) {
  if (!c || !Array.isArray(c.TEAMS)) return;
  var colors = {}, names = [];
  for (var i = 0; i < c.TEAMS.length; i++) {
    var t = c.TEAMS[i]; if (!t || !t.name) continue;
    names.push(t.name);
    if (t.color) colors[t.name] = t.color;
  }
  c.TEAM_COLORS = colors;   // 이름 → 색 (옛 TEAM_COLORS 자리. Object.keys 순서 = TEAMS 순서)
  c.TEAM_NAMES = names;     // 순서대로 팀명
})(APP_CONFIG);
