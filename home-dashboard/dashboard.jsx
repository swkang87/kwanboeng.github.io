// home-dashboard v1.0.0 · HomeData 계약으로 동작하는 독립 ERP 홈 화면입니다.
(function () {
  'use strict';
  var React = window.React;
  var useState = React.useState, useEffect = React.useEffect, useRef = React.useRef, useCallback = React.useCallback;
  var instances = new WeakMap();
  var CARD_NAMES = { greeting: '인사', weather: '날씨', today: '오늘 현황', calendar: '이번 주 일정', notice: '공지', poll: '투표' };
  var DEFAULT_CARDS = Object.keys(CARD_NAMES).map(function (id, index) { return { id: id, order: index, width: id === 'greeting' || id === 'today' ? 'full' : 'half', height: 'normal', hidden: false }; });

  // 업무 날짜는 브라우저의 시간대와 관계없이 한국시간으로 계산합니다.
  function pad(value) { return String(value).padStart(2, '0'); }
  function localDateStr(date) {
    var shifted = new Date(date.getTime() + 9 * 3600000);
    return shifted.getUTCFullYear() + '-' + pad(shifted.getUTCMonth() + 1) + '-' + pad(shifted.getUTCDate());
  }
  function timeText(value) {
    if (!value) return '';
    var date = new Date(value); if (isNaN(date.getTime())) return '';
    var shifted = new Date(date.getTime() + 9 * 3600000);
    return pad(shifted.getUTCHours()) + ':' + pad(shifted.getUTCMinutes());
  }
  function dateText(value, withDay) {
    if (!value) return '';
    var date = new Date(value.length === 10 ? value + 'T12:00:00+09:00' : value);
    if (isNaN(date.getTime())) return '';
    var format = { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' };
    if (withDay) format.weekday = 'long';
    return new Intl.DateTimeFormat('ko-KR', format).format(date);
  }
  function stamp(value) { return value ? dateText(value, false) + ' ' + timeText(value) : ''; }
  function weekRange() {
    var parts = localDateStr(new Date()).split('-');
    var date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    var from = localDateStr(new Date(date.getTime() - 9 * 3600000));
    date.setUTCDate(date.getUTCDate() + 6);
    return { from: from, to: localDateStr(new Date(date.getTime() - 9 * 3600000)) };
  }
  function normalizePrefs(value) {
    var source = value || {}, cards = Array.isArray(source.cards) ? source.cards : [];
    return { theme: source.theme === 'dark' ? 'dark' : 'light', greeting: { title: source.greeting && typeof source.greeting.title === 'string' ? source.greeting.title : '', subtitle: source.greeting && typeof source.greeting.subtitle === 'string' ? source.greeting.subtitle : '' }, cards: DEFAULT_CARDS.map(function (fallback) {
      var card = cards.find(function (entry) { return entry.id === fallback.id; }) || fallback;
      return { id: fallback.id, order: Number.isFinite(card.order) ? card.order : fallback.order, width: card.width === 'full' ? 'full' : 'half', height: ['compact', 'normal', 'tall'].indexOf(card.height) >= 0 ? card.height : 'normal', hidden: card.hidden === true };
    }).sort(function (a, b) { return a.order - b.order; }) };
  }
  function errorText(error) { return error && error.message ? error.message : '요청을 처리하지 못했습니다. 다시 시도해 주세요.'; }
  function call(api, method, args) { return Promise.resolve().then(function () { if (!api || typeof api[method] !== 'function') throw new Error('HomeData.' + method + ' 연결이 준비되지 않았습니다.'); return api[method].apply(api, args || []); }); }

  // 카드마다 요청 순서를 관리하여 늦은 응답이나 해제된 화면의 갱신을 막습니다.
  function useResource(api, method, args, version) {
    var state = useState({ data: null, loading: true, error: '' }), value = state[0], setValue = state[1];
    var alive = useRef(false), sequence = useRef(0), latest = useRef({ api: api, method: method, args: args });
    latest.current = { api: api, method: method, args: args };
    var reload = useCallback(function () {
      if (!alive.current) return Promise.resolve(null);
      var ticket = ++sequence.current, request = latest.current;
      setValue(function (old) { return { data: old.data, loading: true, error: '' }; });
      return call(request.api, request.method, request.args).then(function (data) {
        if (alive.current && sequence.current === ticket) setValue({ data: data, loading: false, error: '' });
        return data;
      }, function (error) {
        if (alive.current && sequence.current === ticket) setValue(function (old) { return { data: old.data, loading: false, error: errorText(error) }; });
        return null;
      });
    }, []);
    useEffect(function () { alive.current = true; return function () { alive.current = false; sequence.current++; }; }, []);
    useEffect(function () { reload(); }, [reload, version]);
    return { data: value.data, loading: value.loading, error: value.error, reload: reload };
  }

  // 고정 SVG 경로를 사용하며 사용자 문자열은 아이콘 코드에 넣지 않습니다.
  function Icon(props) {
    var paths = { edit: 'M15 4l5 5-10 10-6 1 1-6zM13 6l5 5', plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M6 18L18 6', sun: 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1', moon: 'M20 15a9 9 0 0 1-11-11A9 9 0 1 0 20 15z', people: 'M3 21v-3a5 5 0 0 1 10 0v3M16 14a5 5 0 0 1 5 5v2M17 3a4 4 0 0 1 0 8', calendar: 'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16M8 14h2M14 14h2M8 18h2', notice: 'M4 6h16v13H4zM7 10h10M7 14h7', poll: 'M5 20V11h3v9M11 20V4h3v16M17 20v-6h3v6', arrow: 'M5 12h14M15 8l4 4-4 4', up: 'M6 14l6-6 6 6', down: 'M6 10l6 6 6-6', check: 'M5 12l4 4L19 6', refresh: 'M20 7v5h-5M4 17v-5h5M5 7a8 8 0 0 1 13-2l2 2M4 17l2 2a8 8 0 0 0 13-2', pin: 'M12 22s8-8 8-13A8 8 0 0 0 4 9c0 5 8 13 8 13z', settings: 'M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4', briefcase: 'M3 7h18v14H3zM8 7V3h8v4M3 12h18M10 11v3h4v-3', clock: 'M12 8v5l4 2', trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7' };
    return <svg className={'hd-icon ' + (props.className || '')} viewBox="0 0 24 24" aria-hidden="true"><path d={paths[props.name] || paths.notice} />{props.name === 'sun' ? <circle cx="12" cy="12" r="4" /> : null}{props.name === 'clock' ? <circle cx="12" cy="12" r="9" /> : null}{props.name === 'people' ? <circle cx="8" cy="7" r="4" /> : null}{props.name === 'pin' ? <circle cx="12" cy="9" r="3" /> : null}</svg>;
  }
  function WeatherIcon(props) {
    var kind = props.kind, cloudy = ['partly', 'cloudy', 'rain', 'snow', 'sleet', 'shower'].indexOf(kind) >= 0;
    if (!kind) return <span className="hd-weather-icon hd-weather-icon-empty" />;
    return <svg className={'hd-weather-icon hd-weather-' + kind} viewBox="0 0 64 64" aria-hidden="true">{kind === 'clear' || kind === 'partly' ? <g className="hd-weather-sun"><circle cx={cloudy ? 23 : 32} cy={cloudy ? 23 : 29} r="12" /><path d="M23 3v5M6 10l4 4M3 26h5M39 9l-4 5M44 26h5M23 43v5" /></g> : null}{cloudy ? <path className="hd-weather-cloud" d="M15 43a10 10 0 0 1-1-20 15 15 0 0 1 29-1 11 11 0 1 1 4 21z" /> : null}{['rain', 'sleet', 'shower'].indexOf(kind) >= 0 ? <path className="hd-weather-rain" d="M20 49l-3 7M33 49l-3 7M46 49l-3 7" /> : null}{kind === 'snow' || kind === 'sleet' ? <path className="hd-weather-snow" d="M25 48v10M20 53h10M39 48v10M34 53h10" /> : null}</svg>;
  }
  function CivilArt() {
    return <svg className="hd-civil-art" viewBox="0 0 400 160" aria-hidden="true"><path className="hd-art-ground" d="M5 140H395" /><path className="hd-art-road" d="M20 135c70-90 130-70 175-70s100-20 175-50M30 151c60-85 117-67 168-67s110-23 183-51" /><path className="hd-art-center" d="M25 144c65-88 123-69 171-69s105-21 178-50" /><path className="hd-art-building" d="M245 132V53h35v79M285 132V31h40v101M252 64h21M252 78h21M252 92h21M252 106h21M294 43h22M294 58h22M294 73h22M294 88h22M294 103h22" /><path className="hd-art-crane" d="M335 130V18M335 18h55M335 18l-32 20h87M375 38v35M371 73h8M330 55l10 12-10 12 10 12-10 12 10 12M330 130h10" /><g className="hd-art-machine"><path d="M90 132h65a7 7 0 0 1 0 14H90a7 7 0 0 1 0-14zM100 132v-26h29l10 26M108 112h16l5 13h-21zM138 129l15-39 35 19 6 18-14 4-5-15-16-10-10 28" /><circle cx="97" cy="139" r="3" /><circle cx="145" cy="139" r="3" /></g></svg>;
  }
  function Button(props) { return <button type={props.type || 'button'} className={'hd-button ' + (props.primary ? 'hd-button-primary ' : '') + (props.danger ? 'hd-button-danger ' : '') + (props.small ? 'hd-button-small ' : '') + (props.className || '')} onClick={props.onClick} disabled={props.disabled} title={props.title} aria-label={props.ariaLabel}>{props.icon ? <Icon name={props.icon} /> : null}{props.children}</button>; }
  function Empty(props) { return <div className="hd-empty"><Icon name={props.icon || 'notice'} /><strong>{props.title}</strong>{props.children ? <p>{props.children}</p> : null}</div>; }
  function ErrorBox(props) { return props.message ? <div className="hd-error" role="alert"><span>{props.message}</span>{props.onRetry ? <Button small icon="refresh" onClick={props.onRetry}>다시 시도</Button> : null}</div> : null; }
  function LoadState(props) { return <React.Fragment>{props.resource.loading ? <div className="hd-loading" role="status">{props.resource.data ? '업데이트 중…' : '불러오는 중…'}</div> : null}<ErrorBox message={props.resource.error} onRetry={props.resource.reload} /></React.Fragment>; }

  // 편집창의 키보드 포커스를 모으고 닫힐 때 원래 버튼으로 돌려줍니다.
  function Dialog(props) {
    var ref = useRef(null), titleId = React.useId();
    useEffect(function () { var before = document.activeElement, first = ref.current.querySelector('input,textarea,select,button'); if (first) first.focus(); return function () { if (before && before.isConnected) before.focus(); }; }, []);
    function keydown(event) {
      if (event.key === 'Escape' && props.onClose) { event.stopPropagation(); props.onClose(); }
      if (event.key !== 'Tab') return;
      var nodes = Array.from(ref.current.querySelectorAll('button,input,select,textarea,[tabindex]')).filter(function (node) { return !node.disabled && node.offsetParent !== null; });
      if (!nodes.length) return;
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    return <div className="hd-modal-backdrop"><section className={'hd-modal ' + (props.wide ? 'hd-modal-wide' : '')} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} onKeyDown={keydown}><header className="hd-modal-head"><div><h2 id={titleId}>{props.title}</h2>{props.intro ? <p>{props.intro}</p> : null}</div><Button small icon="close" ariaLabel="닫기" onClick={props.onClose} disabled={!props.onClose} /></header>{props.children}</section></div>;
  }
  function Field(props) { return <label className={'hd-field ' + (props.className || '')}><span>{props.label}</span>{props.children}</label>; }
  function Card(props) { return <section className={'hd-card hd-card-' + props.id + ' hd-width-' + props.layout.width + ' hd-height-' + props.layout.height} data-card-id={props.id}><header className="hd-card-head"><div className="hd-card-title"><span className="hd-card-icon"><Icon name={props.icon} /></span><h2>{CARD_NAMES[props.id]}</h2></div>{props.tools}</header><div className="hd-card-body">{props.children}</div></section>; }

  // 사용자별 인사 문구는 기본 설정 전체와 함께 저장합니다.
  function GreetingEditor(props) {
    var t = useState(props.greeting.title), s = useState(props.greeting.subtitle), e = useState(''), b = useState(false);
    function submit(event) { event.preventDefault(); if (!t[0].trim()) { e[1]('인사 제목을 입력하세요.'); return; } b[1](true); e[1](''); props.onSave({ title: t[0].trim(), subtitle: s[0].trim() }).then(props.onClose, function (error) { e[1](errorText(error)); b[1](false); }); }
    return <Dialog title="인사 문구 수정" intro="나의 홈 화면에 표시할 제목과 설명을 저장합니다." onClose={b[0] ? null : props.onClose}><form onSubmit={submit}><Field label="제목"><input required maxLength="100" value={t[0]} onChange={function (event) { t[1](event.target.value); }} /></Field><Field label="설명"><textarea rows="3" maxLength="300" value={s[0]} onChange={function (event) { s[1](event.target.value); }} /></Field><ErrorBox message={e[0]} /><footer className="hd-modal-actions"><Button onClick={props.onClose} disabled={b[0]}>취소</Button><Button primary type="submit" icon="check" disabled={b[0]}>{b[0] ? '저장 중…' : '문구 저장'}</Button></footer></form></Dialog>;
  }
  var GreetingCard = React.memo(function GreetingCard(props) { return <section className={'hd-card hd-card-greeting hd-width-' + props.layout.width + ' hd-height-' + props.layout.height} data-card-id="greeting"><div className="hd-greeting-copy"><p className="hd-eyebrow">TODAY, TOGETHER</p><h2>{props.greeting.title || '오늘의 업무를 시작하세요.'}</h2>{props.greeting.subtitle ? <p className="hd-greeting-subtitle">{props.greeting.subtitle}</p> : null}<span className="hd-greeting-date">{dateText(localDateStr(new Date()), true)}</span></div><CivilArt /><Button className="hd-greeting-edit" small icon="edit" onClick={props.onEdit} disabled={props.disabled}>문구 수정</Button></section>; });

  // 서버가 보내지 않은 날씨 수치와 오류 상태는 임의로 채우지 않습니다.
  var WeatherCard = React.memo(function WeatherCard(props) {
    var resource = useResource(props.api, 'getWeather', [], props.version), data = resource.data, current = data && data.current ? data.current : {};
    var hours = data && Array.isArray(data.hourly) ? data.hourly : [];
    return <Card id="weather" layout={props.layout} icon="sun" tools={<span className="hd-card-meta">{props.label}</span>}><LoadState resource={resource} />{data ? <React.Fragment><ErrorBox message={data.error || ''} onRetry={resource.reload} /><div className="hd-weather-now"><WeatherIcon kind={current.icon} /><div><div className="hd-temperature">{current.temp !== null && current.temp !== undefined ? <React.Fragment>{current.temp}<span>°</span></React.Fragment> : null}</div><p>{current.sky || ''}</p></div><span className="hd-weather-label">{data.label || ''}</span></div>{hours.length ? <div className="hd-hourly">{hours.map(function (hour, index) { return <div className="hd-hour" key={hour.time || index}><span>{timeText(hour.time)}</span><WeatherIcon kind={hour.icon} /><strong>{hour.temp !== null && hour.temp !== undefined ? hour.temp + '°' : ''}</strong><small>{hour.pop !== null && hour.pop !== undefined ? hour.pop + '%' : ''}</small></div>; })}</div> : null}<div className="hd-weather-foot"><span>{hours.length ? '시간별 기온 · 강수확률' : ''}</span><span>{data.updatedAt ? '갱신 ' + stamp(data.updatedAt) : ''}</span></div></React.Fragment> : !resource.loading && !resource.error ? <Empty title="표시할 날씨 정보가 없습니다." icon="sun" /> : null}</Card>;
  });

  // 출장 입력은 편집 권한이 있는 직원에 한해 노출하고 연차는 읽기 전용입니다.
  function TripDialog(props) {
    var person = props.person, initial = person.returnAt ? localDateStr(new Date(person.returnAt)) + 'T' + timeText(person.returnAt) : '';
    var destination = useState(person.destination || ''), returnAt = useState(initial), busy = useState(false), error = useState('');
    function submit(event) {
      event.preventDefault(); if (!destination[0].trim()) { error[1]('출장·외근 목적지를 입력하세요.'); return; }
      busy[1](true); error[1](''); call(props.api, 'setTrip', [person.id, { destination: destination[0].trim(), returnAt: returnAt[0] ? returnAt[0] + ':00+09:00' : null }]).then(function () { props.onSaved(); props.onClose(); }, function (reason) { error[1](errorText(reason)); busy[1](false); });
    }
    return <Dialog title={person.name + ' · 출장·외근'} intro="목적지를 남겨 동료가 현재 상황을 알 수 있게 합니다." onClose={busy[0] ? null : props.onClose}><form onSubmit={submit}><Field label="목적지"><input required maxLength="120" value={destination[0]} onChange={function (event) { destination[1](event.target.value); }} placeholder="방문 장소를 입력하세요" /></Field><Field label="복귀 예정 (선택)"><input type="datetime-local" value={returnAt[0]} onChange={function (event) { returnAt[1](event.target.value); }} /></Field><ErrorBox message={error[0]} /><footer className="hd-modal-actions"><Button onClick={props.onClose} disabled={busy[0]}>취소</Button><Button primary type="submit" icon="briefcase" disabled={busy[0]}>출장 저장</Button></footer></form></Dialog>;
  }
  var TodayCard = React.memo(function TodayCard(props) {
    var resource = useResource(props.api, 'getToday', [], props.version), selected = useState(null), busy = useState(''), error = useState('');
    var staff = resource.data && Array.isArray(resource.data.staff) ? resource.data.staff : [];
    var counts = { office: 0, trip: 0, leave: 0 }; staff.forEach(function (person) { if (counts[person.status] !== undefined) counts[person.status]++; });
    function comeBack(person) { if (!person.canEdit || person.status !== 'trip') return; busy[1](person.id); error[1](''); call(props.api, 'clearTrip', [person.id]).then(resource.reload).then(function () { busy[1](''); }, function (reason) { error[1](errorText(reason)); busy[1](''); }); }
    return <Card id="today" layout={props.layout} icon="people" tools={<span className="hd-card-meta">{resource.data ? dateText(resource.data.date, false) : ''}</span>}><LoadState resource={resource} /><ErrorBox message={error[0]} />{resource.data ? <React.Fragment><div className="hd-status-summary"><span><i className="hd-dot hd-dot-office" />사무실 <strong>{counts.office}</strong></span><span><i className="hd-dot hd-dot-trip" />출장·외근 <strong>{counts.trip}</strong></span><span><i className="hd-dot hd-dot-leave" />연차 <strong>{counts.leave}</strong></span></div><div className="hd-staff-grid">{staff.map(function (person) { var status = ['office', 'trip', 'leave'].indexOf(person.status) >= 0 ? person.status : 'office'; return <article className={'hd-person hd-person-' + status} key={person.id} data-staff-id={person.id}><div className="hd-person-head"><span className="hd-avatar">{person.name ? person.name.slice(-1) : ''}</span><div><strong>{person.name}</strong><small>{person.team || ''}</small></div><span className={'hd-status hd-status-' + status}>{status === 'trip' ? '출장·외근' : status === 'leave' ? '연차' : '사무실'}</span></div><div className="hd-person-place">{status === 'trip' ? <React.Fragment><span><Icon name="pin" />{person.destination || ''}</span>{person.returnAt ? <small>복귀 예정 {stamp(person.returnAt)}</small> : null}</React.Fragment> : <span>{status === 'leave' ? person.leaveType || '연차' : '사무실 근무'}</span>}</div>{person.canEdit && status !== 'leave' ? <div className="hd-person-actions"><Button small onClick={function () { selected[1](person); }} disabled={!!busy[0]}>출장</Button><Button small onClick={function () { comeBack(person); }} disabled={!!busy[0] || status !== 'trip'}>{busy[0] === person.id ? '처리 중…' : '복귀'}</Button></div> : <span className="hd-person-readonly">{status === 'leave' ? '휴가 일정' : '상태 보기'}</span>}<div className="hd-person-updated">{person.updatedByName || ''}{person.updatedByName && person.updatedAt ? ' · ' : ''}{stamp(person.updatedAt)}</div></article>; })}</div>{!staff.length ? <Empty title="등록된 직원 현황이 없습니다." icon="people" /> : null}</React.Fragment> : null}{selected[0] ? <TripDialog api={props.api} person={selected[0]} onSaved={resource.reload} onClose={function () { selected[1](null); }} /> : null}</Card>;
  });

  // 주간 일정과 공지는 읽기 전용으로 표시합니다.
  var CalendarCard = React.memo(function CalendarCard(props) {
    var range = weekRange(), resource = useResource(props.api, 'getEvents', [range.from, range.to], props.version);
    var events = Array.isArray(resource.data) ? resource.data.slice().sort(function (a, b) { return (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')); }) : [];
    return <Card id="calendar" layout={props.layout} icon="calendar" tools={<span className="hd-card-meta">{dateText(range.from, false)} — {dateText(range.to, false)}</span>}><LoadState resource={resource} /><div className="hd-event-list">{events.map(function (event) { return <article className={'hd-event ' + (event.date === localDateStr(new Date()) ? 'hd-event-today' : '')} key={event.id}><time className="hd-event-date" dateTime={event.date}><strong>{event.date.slice(-2)}</strong><span>{new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' }).format(new Date(event.date + 'T12:00:00+09:00'))}</span></time><div><span className="hd-event-time">{event.allDay ? '종일' : [event.startTime, event.endTime].filter(Boolean).join(' – ')}</span><h3>{event.title}</h3></div>{event.date === localDateStr(new Date()) ? <span className="hd-badge">오늘</span> : null}</article>; })}</div>{!resource.loading && !resource.error && !events.length ? <Empty title="이번 주 등록된 일정이 없습니다." icon="calendar">새 일정이 등록되면 이곳에서 확인할 수 있습니다.</Empty> : null}</Card>;
  });
  var NoticeCard = React.memo(function NoticeCard(props) {
    var resource = useResource(props.api, 'getNotices', [5], props.version), error = useState('');
    var notices = Array.isArray(resource.data) ? resource.data.slice(0, 5) : [];
    function open(item) { error[1](''); if (typeof props.onOpenNotice !== 'function') { error[1]('공지 상세 화면 연결이 준비되지 않았습니다.'); return; } try { props.onOpenNotice(item.id); } catch (reason) { error[1](errorText(reason)); } }
    return <Card id="notice" layout={props.layout} icon="notice" tools={<span className="hd-card-meta">최근 5개</span>}><LoadState resource={resource} /><ErrorBox message={error[0]} /><div className="hd-notice-list">{notices.map(function (item) { return <button type="button" className="hd-notice-item" key={item.id} data-notice-id={item.id} onClick={function () { open(item); }}><div><h3>{item.title}</h3><span>{item.authorName || ''}{item.authorName && item.createdAt ? ' · ' : ''}{dateText(item.createdAt, false)}</span></div><Icon name="arrow" /></button>; })}</div>{!resource.loading && !resource.error && !notices.length ? <Empty title="등록된 공지가 없습니다." /> : null}</Card>;
  });

  // 투표의 수정 권한과 마감 상태는 버튼 표시와 요청 직전에 확인합니다.
  function PollCreateDialog(props) {
    var title = useState(''), date = useState(props.date || localDateStr(new Date())), options = useState(''), busy = useState(false), error = useState('');
    function submit(event) {
      event.preventDefault(); var choices = options[0].split(/\r?\n/).map(function (text) { return text.trim(); }).filter(Boolean);
      if (!title[0].trim() || !date[0]) { error[1]('제목과 투표 날짜를 입력하세요.'); return; }
      if (choices.length < 2 || choices.length > 12) { error[1]('후보를 한 줄에 하나씩 2~12개 입력하세요.'); return; }
      busy[1](true); error[1](''); call(props.api, 'createPoll', [{ title: title[0].trim(), date: date[0], options: choices }]).then(function (poll) { props.onSaved(poll); props.onClose(); }, function (reason) { error[1](errorText(reason)); busy[1](false); });
    }
    return <Dialog title="새 투표" intro="후보를 한 줄에 하나씩 적어 간단하게 투표를 만드세요." onClose={busy[0] ? null : props.onClose}><form onSubmit={submit}><Field label="제목"><input required maxLength="100" value={title[0]} onChange={function (event) { title[1](event.target.value); }} /></Field><Field label="날짜"><input required type="date" value={date[0]} onChange={function (event) { date[1](event.target.value); }} /></Field><Field label="후보 · 한 줄에 하나, 2~12개"><textarea rows="5" required maxLength="3000" placeholder={'첫 번째 후보\n두 번째 후보'} value={options[0]} onChange={function (event) { options[1](event.target.value); }} /></Field><ErrorBox message={error[0]} /><footer className="hd-modal-actions"><Button onClick={props.onClose} disabled={busy[0]}>취소</Button><Button primary icon="plus" type="submit" disabled={busy[0]}>{busy[0] ? '만드는 중…' : '투표 만들기'}</Button></footer></form></Dialog>;
  }
  function PollManageDialog(props) {
    var value = useState(props.poll), poll = value[0], title = useState(''), confirm = useState(null), busy = useState(false), error = useState('');
    useEffect(function () { value[1](props.poll); }, [props.poll]);
    function perform(method, args) {
      if (!poll.canManage || busy[0] || (poll.closed && method !== 'deletePoll')) return;
      busy[1](true); error[1](''); call(props.api, method, args).then(function (result) {
        if (method === 'deletePoll') { props.onSaved(null); props.onClose(); return; }
        value[1](result); props.onSaved(result); confirm[1](null); title[1](''); busy[1](false);
      }, function (reason) { error[1](errorText(reason)); busy[1](false); });
    }
    function add(event) { event.preventDefault(); if (!title[0].trim()) { error[1]('추가할 후보 이름을 입력하세요.'); return; } perform('addOption', [poll.id, title[0].trim()]); }
    function executeConfirm() { var action = confirm[0]; if (!action) return; if (action.kind === 'delete') perform('deletePoll', [poll.id]); else if (action.kind === 'close') perform('closePoll', [poll.id]); else perform('removeOption', [poll.id, action.option.id]); }
    return <Dialog title="투표 관리" intro={poll.title + ' · ' + dateText(poll.date, false)} onClose={busy[0] ? null : props.onClose}><ErrorBox message={error[0]} />{confirm[0] ? <div className="hd-confirm-panel"><strong>{confirm[0].kind === 'delete' ? '투표와 참여 결과를 모두 삭제할까요?' : confirm[0].kind === 'close' ? '이 투표를 마감할까요?' : '이 후보와 해당 투표를 삭제할까요?'}</strong><p>{confirm[0].kind === 'delete' ? '모든 참여자의 화면에서 삭제되며 되돌릴 수 없습니다.' : confirm[0].kind === 'close' ? '마감 후에는 투표와 후보를 변경할 수 없습니다.' : confirm[0].option.title}</p><div className="hd-inline-actions"><Button small onClick={function () { confirm[1](null); }} disabled={busy[0]}>돌아가기</Button><Button small danger onClick={executeConfirm} disabled={busy[0]}>{confirm[0].kind === 'close' ? '마감 확인' : '삭제 확인'}</Button></div></div> : <React.Fragment>{poll.closed ? <div className="hd-info">마감된 투표입니다. 투표 전체 삭제만 가능합니다.</div> : null}<div className="hd-manage-options">{poll.options.map(function (option) { return <div className="hd-manage-option" key={option.id} data-option-id={option.id}><span>{option.title}</span><small>{option.votes}표</small><Button small danger icon="trash" ariaLabel={option.title + ' 후보 삭제'} disabled={busy[0] || poll.closed || poll.options.length <= 2} onClick={function () { confirm[1]({ kind: 'option', option: option }); }}>삭제</Button></div>; })}</div>{!poll.closed ? <form className="hd-option-form" onSubmit={add}><Field label="후보 추가"><input maxLength="100" value={title[0]} onChange={function (event) { title[1](event.target.value); }} disabled={busy[0] || poll.options.length >= 12} /></Field><Button type="submit" icon="plus" disabled={busy[0] || poll.options.length >= 12}>추가</Button></form> : null}<p className="hd-field-hint">후보는 2~12개로 유지합니다.</p><footer className="hd-modal-actions hd-manage-actions"><Button danger icon="trash" onClick={function () { confirm[1]({ kind: 'delete' }); }} disabled={busy[0]}>투표 삭제</Button>{!poll.closed ? <Button primary onClick={function () { confirm[1]({ kind: 'close' }); }} disabled={busy[0]}>투표 마감</Button> : null}</footer></React.Fragment>}</Dialog>;
  }
  var PollCard = React.memo(function PollCard(props) {
    var resource = useResource(props.api, 'listPolls', [], props.version), day = useState(null), chosen = useState(''), dialog = useState(''), managedId = useState(''), busy = useState(false), error = useState('');
    var polls = Array.isArray(resource.data) ? resource.data : [], today = localDateStr(new Date());
    var ordered = polls.slice().sort(function (a, b) { return a.date.localeCompare(b.date); });
    var initial = ordered.find(function (poll) { return poll.date === today; }) || ordered.find(function (poll) { return poll.date > today; }) || ordered[ordered.length - 1];
    var selectedDate = day[0] || (initial ? initial.date : today), dated = ordered.filter(function (poll) { return poll.date === selectedDate; });
    var poll = dated.find(function (item) { return item.id === chosen[0]; }) || dated[0] || null;
    var managedPoll = polls.find(function (item) { return item.id === managedId[0]; }) || null;
    useEffect(function () {
      if (!Array.isArray(resource.data)) return;
      if (!day[0] && !chosen[0] && initial) { day[1](initial.date); chosen[1](initial.id); }
      else if (day[0] && !chosen[0] && dated.length) { chosen[1](dated[0].id); }
      else if (chosen[0] && !polls.some(function (item) { return item.id === chosen[0]; })) { chosen[1](dated.length ? dated[0].id : ''); }
      if (dialog[0] === 'manage' && (!managedPoll || !managedPoll.canManage)) { dialog[1](''); managedId[1](''); }
    }, [resource.data]);
    function changed(result) { if (result) { chosen[1](result.id); day[1](result.date); } resource.reload(); }
    function vote(optionId) { if (!poll || poll.closed || busy[0] || !props.me || !props.me.id) return; busy[1](true); error[1](''); call(props.api, optionId ? 'vote' : 'unvote', optionId ? [poll.id, optionId] : [poll.id]).then(resource.reload).then(function () { busy[1](false); }, function (reason) { error[1](errorText(reason)); busy[1](false); }); }
    return <Card id="poll" layout={props.layout} icon="poll" tools={<Button small icon="plus" onClick={function () { dialog[1]('create'); }} disabled={!props.me || !props.me.id}>새 투표</Button>}><LoadState resource={resource} /><ErrorBox message={error[0]} /><div className="hd-poll-filter"><Field label="투표 날짜"><input type="date" value={selectedDate} onChange={function (event) { var date = event.target.value || today, first = ordered.find(function (item) { return item.date === date; }); day[1](date); chosen[1](first ? first.id : ''); }} /></Field><Field label="등록된 투표"><select value={poll ? poll.id : ''} onChange={function (event) { var next = polls.find(function (item) { return item.id === event.target.value; }); if (next) { chosen[1](next.id); day[1](next.date); } }}><option value="" disabled>투표 선택</option>{ordered.map(function (item) { return <option value={item.id} key={item.id}>{dateText(item.date, false)} · {item.title}{item.closed ? ' (마감)' : ''}</option>; })}</select></Field></div>{poll ? <div className="hd-poll-detail" data-poll-id={poll.id}><div className="hd-poll-heading"><div><span className={'hd-badge ' + (poll.closed ? 'hd-badge-muted' : '')}>{poll.closed ? '마감' : '진행 중'}</span><h3>{poll.title}</h3></div>{poll.canManage ? <Button small icon="settings" onClick={function () { managedId[1](poll.id); dialog[1]('manage'); }}>투표 관리</Button> : null}</div><div className="hd-poll-options">{poll.options.map(function (option) { var percent = poll.totalVotes > 0 ? Math.round(option.votes * 100 / poll.totalVotes) : 0, mine = poll.myOptionId === option.id; return <button type="button" className={'hd-poll-option ' + (mine ? 'hd-poll-option-mine' : '')} aria-pressed={mine} key={option.id} data-option-id={option.id} disabled={poll.closed || busy[0] || !props.me || !props.me.id} onClick={function () { vote(option.id); }}><span className="hd-poll-meter" style={{ width: Math.max(0, Math.min(100, percent)) + '%' }} /><span className="hd-poll-choice"><span className="hd-poll-check">{mine ? <Icon name="check" /> : null}</span><strong>{option.title}</strong></span><span className="hd-poll-score">{option.votes}표 <small>{percent}%</small></span></button>; })}</div><footer className="hd-poll-footer"><span>{poll.totalVotes}명 참여{poll.createdByName ? ' · ' + poll.createdByName : ''}</span>{poll.myOptionId && !poll.closed ? <Button small onClick={function () { vote(null); }} disabled={busy[0]}>내 투표 취소</Button> : <span>{poll.closed ? '결과 보기' : '후보를 눌러 투표하세요'}</span>}</footer>{!poll.closed && poll.myOptionId ? <p className="hd-field-hint">다른 후보를 누르면 내 투표가 변경됩니다.</p> : null}</div> : !resource.loading && !resource.error ? <Empty title="이 날짜에 등록된 투표가 없습니다." icon="poll">새 투표를 만들거나 다른 날짜의 투표를 선택하세요.</Empty> : null}{dialog[0] === 'create' ? <PollCreateDialog api={props.api} date={selectedDate} onSaved={changed} onClose={function () { dialog[1](''); }} /> : null}{dialog[0] === 'manage' && managedPoll && managedPoll.canManage ? <PollManageDialog key={managedPoll.id} api={props.api} poll={managedPoll} onSaved={changed} onClose={function () { dialog[1](''); }} /> : null}</Card>;
  });

  // 카드의 순서·폭·높이·표시 여부를 한 번의 설정 저장으로 적용합니다.
  function LayoutDialog(props) {
    var draft = useState(props.prefs.cards.map(function (card) { return Object.assign({}, card); })), busy = useState(false), error = useState('');
    function change(id, patch) { draft[1](draft[0].map(function (card) { return card.id === id ? Object.assign({}, card, patch) : card; })); }
    function move(index, distance) { var next = draft[0].slice(), target = index + distance; if (target < 0 || target >= next.length) return; var item = next.splice(index, 1)[0]; next.splice(target, 0, item); draft[1](next); }
    function submit(event) { event.preventDefault(); busy[1](true); error[1](''); var cards = draft[0].map(function (card, index) { return Object.assign({}, card, { order: index }); }); props.onSave(cards).then(props.onClose, function (reason) { error[1](errorText(reason)); busy[1](false); }); }
    return <Dialog title="화면 편집" intro="카드 순서와 크기를 내 업무에 맞게 정하세요." wide onClose={busy[0] ? null : props.onClose}><form onSubmit={submit}><div className="hd-layout-list">{draft[0].map(function (card, index) { return <div className="hd-layout-row" key={card.id} data-layout-id={card.id}><div className="hd-layout-order"><Button small icon="up" ariaLabel={CARD_NAMES[card.id] + ' 위로'} disabled={busy[0] || index === 0} onClick={function () { move(index, -1); }} /><Button small icon="down" ariaLabel={CARD_NAMES[card.id] + ' 아래로'} disabled={busy[0] || index === draft[0].length - 1} onClick={function () { move(index, 1); }} /></div><strong>{CARD_NAMES[card.id]}</strong><Field label="폭"><select aria-label={CARD_NAMES[card.id] + ' 폭'} value={card.width} onChange={function (event) { change(card.id, { width: event.target.value }); }}><option value="half">절반</option><option value="full">전체</option></select></Field><Field label="높이"><select aria-label={CARD_NAMES[card.id] + ' 높이'} value={card.height} onChange={function (event) { change(card.id, { height: event.target.value }); }}><option value="compact">낮게</option><option value="normal">보통</option><option value="tall">높게</option></select></Field><label className="hd-hide-option"><input type="checkbox" checked={card.hidden} onChange={function (event) { change(card.id, { hidden: event.target.checked }); }} />숨김</label></div>; })}</div><ErrorBox message={error[0]} /><footer className="hd-modal-actions"><Button onClick={props.onClose} disabled={busy[0]}>취소</Button><Button primary icon="check" type="submit" disabled={busy[0]}>화면 저장</Button></footer></form></Dialog>;
  }

  // 구독 이벤트는 카드별 버전만 갱신하여 관련 데이터만 다시 읽습니다.
  function Dashboard(props) {
    var me = useResource(props.api, 'getMe', [], 0), preferences = useResource(props.api, 'getPrefs', [], 0);
    var saved = useState(null), saving = useState(false), saveError = useState(''), dialog = useState(''), versions = useState({ today: 0, poll: 0, notice: 0, event: 0, weather: 0 }), mobile = useState(window.innerWidth <= props.config.mobileMaxWidth), subscriptionError = useState('');
    var prefs = normalizePrefs(saved[0] || preferences.data), alive = useRef(true);
    useEffect(function () { alive.current = true; return function () { alive.current = false; }; }, []);
    useEffect(function () { function resized() { mobile[1](window.innerWidth <= props.config.mobileMaxWidth); } window.addEventListener('resize', resized); resized(); return function () { window.removeEventListener('resize', resized); }; }, [props.config.mobileMaxWidth]);
    useEffect(function () {
      var unsubscribe = null;
      try {
        if (!props.api || typeof props.api.subscribe !== 'function') throw new Error('실시간 변경 알림 연결이 준비되지 않았습니다.');
        unsubscribe = props.api.subscribe(function (event) { if (alive.current && event && Object.prototype.hasOwnProperty.call(versions[0], event.type)) versions[1](function (old) { var next = Object.assign({}, old); next[event.type]++; return next; }); });
        if (typeof unsubscribe !== 'function') throw new Error('HomeData.subscribe는 구독 해제 함수를 반환해야 합니다.');
      } catch (error) { subscriptionError[1](errorText(error)); }
      return function () { if (typeof unsubscribe === 'function') unsubscribe(); };
    }, [props.api]);
    function save(next) {
      saving[1](true); saveError[1]('');
      return call(props.api, 'savePrefs', [next]).then(function (result) { if (alive.current) { saved[1](normalizePrefs(result)); saving[1](false); } return result; }, function (error) { if (alive.current) { saveError[1](errorText(error)); saving[1](false); } throw error; });
    }
    function theme() { save(Object.assign({}, prefs, { theme: prefs.theme === 'dark' ? 'light' : 'dark' })).catch(function () {}); }
    var disabledPrefs = saving[0] || preferences.loading || !!preferences.error;
    var memoLayouts = React.useMemo(function () { return prefs.cards; }, [JSON.stringify(prefs.cards)]);
    var memoGreeting = React.useMemo(function () { return prefs.greeting; }, [prefs.greeting.title, prefs.greeting.subtitle]);
    var editGreeting = useCallback(function () { dialog[1]('greeting'); }, []);
    var name = me.data ? me.data.name : '', team = me.data ? me.data.team : '';
    return <div className={'hd-dashboard ' + (mobile[0] ? 'hd-mobile' : '')} data-theme={prefs.theme} style={{ '--hd-primary': props.config.primaryColor }}><div className="hd-dashboard-inner"><header className="hd-header"><div className="hd-brand">{props.config.logoUrl ? <img className="hd-logo" src={props.config.logoUrl} alt={props.config.companyName || ''} /> : <span className="hd-brand-symbol"><Icon name="briefcase" /></span>}<div>{props.config.companyName ? <span className="hd-company-name">{props.config.companyName}</span> : null}<h1>홈</h1></div></div><div className="hd-header-actions">{name ? <div className="hd-user"><span className="hd-user-avatar">{name.slice(-1)}</span><div><strong>{name}</strong>{team ? <small>{team}</small> : null}</div></div> : null}<Button small icon={prefs.theme === 'dark' ? 'sun' : 'moon'} onClick={theme} disabled={disabledPrefs} ariaLabel={prefs.theme === 'dark' ? '밝게' : '어둡게'}>{prefs.theme === 'dark' ? '밝게' : '어둡게'}</Button>{!mobile[0] ? <Button small icon="settings" onClick={function () { dialog[1]('layout'); }} disabled={disabledPrefs}>화면 편집</Button> : null}</div></header><div className="hd-page-label"><span>나의 워크스페이스</span><span>{dateText(localDateStr(new Date()), true)}</span></div><ErrorBox message={me.error} onRetry={me.reload} /><ErrorBox message={preferences.error} onRetry={preferences.reload} /><ErrorBox message={subscriptionError[0]} /><ErrorBox message={saveError[0]} /><main className="hd-grid">{memoLayouts.filter(function (layout) { return !layout.hidden; }).map(function (layout) {
      if (layout.id === 'greeting') return <GreetingCard key={layout.id} layout={layout} greeting={memoGreeting} onEdit={editGreeting} disabled={disabledPrefs} />;
      if (layout.id === 'weather') return <WeatherCard key={layout.id} layout={layout} api={props.api} version={versions[0].weather} label={props.config.weatherLabel} />;
      if (layout.id === 'today') return <TodayCard key={layout.id} layout={layout} api={props.api} version={versions[0].today} />;
      if (layout.id === 'calendar') return <CalendarCard key={layout.id} layout={layout} api={props.api} version={versions[0].event} />;
      if (layout.id === 'notice') return <NoticeCard key={layout.id} layout={layout} api={props.api} version={versions[0].notice} onOpenNotice={props.onOpenNotice} />;
      return <PollCard key={layout.id} layout={layout} api={props.api} version={versions[0].poll} me={me.data} />;
    })}</main>{memoLayouts.every(function (layout) { return layout.hidden; }) ? <Empty title="모든 카드가 숨겨져 있습니다.">화면 편집에서 표시할 카드를 선택하세요.</Empty> : null}<footer className="hd-page-footer"><span>함께 확인하고, 편하게 이어가는 하루</span><span>HOME DASHBOARD · 1.0.0</span></footer>{dialog[0] === 'greeting' ? <GreetingEditor greeting={prefs.greeting} onSave={function (greeting) { return save(Object.assign({}, prefs, { greeting: greeting })); }} onClose={function () { dialog[1](''); }} /> : null}{dialog[0] === 'layout' && !mobile[0] ? <LayoutDialog prefs={prefs} onSave={function (cards) { return save(Object.assign({}, prefs, { cards: cards })); }} onClose={function () { dialog[1](''); }} /> : null}</div></div>;
  }

  // 공개 진입점은 하나이며 같은 요소에 다시 연결하면 이전 화면을 해제합니다.
  window.HomeDashboard = function (rootElement, options) {
    if (!rootElement || rootElement.nodeType !== 1) throw new Error('홈 화면을 표시할 요소가 필요합니다.');
    var old = instances.get(rootElement); if (old) old.destroy();
    var settings = window.HOME_CONFIG || {}, config = { companyName: typeof settings.companyName === 'string' ? settings.companyName : '', logoUrl: typeof settings.logoUrl === 'string' ? settings.logoUrl : '', primaryColor: typeof settings.primaryColor === 'string' && window.CSS && window.CSS.supports('color', settings.primaryColor) ? settings.primaryColor : 'var(--hd-primary-default)', weatherLabel: typeof settings.weatherLabel === 'string' ? settings.weatherLabel : '', mobileMaxWidth: Number.isFinite(settings.mobileMaxWidth) && settings.mobileMaxWidth > 0 ? settings.mobileMaxWidth : 768 };
    var root = window.ReactDOM.createRoot(rootElement), destroyed = false;
    var instance = { destroy: function () { if (destroyed) return; destroyed = true; root.unmount(); if (instances.get(rootElement) === instance) instances.delete(rootElement); } };
    instances.set(rootElement, instance);
    root.render(<Dashboard api={window.HomeData} config={config} onOpenNotice={options && options.onOpenNotice} />);
    return instance;
  };
}());
