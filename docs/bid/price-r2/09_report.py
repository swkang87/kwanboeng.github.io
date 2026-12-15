# 입찰관리 price-r2 — 분야별 보고서(cm · design · survey · safety · ugsafety .md) 만들기
# 실행: python 09_report.py   (results/p_all.json 을 읽음 — 06 → 07 을 먼저)
import json, os
H = os.path.dirname(os.path.abspath(__file__))
d = json.load(open(os.path.join(H, 'results', 'p_all.json'), encoding='utf-8'))
NAMES = dict(cm='① 건설사업관리(감리)', design='② 설계', survey='③ 측량', safety='④ 안전점검', ugsafety='⑤ 지하안전평가')
DATA = {  # 08_checks.sql 결과(2026-12-15) — 분야별 공고 상태 · 우리 투찰 · 이상한 투찰 사정률
    'cm': dict(done=68, ready=125, wait=8, ours=61, bad=dict(lt95=5, gt105=33, null=2)),
    'design': dict(done=112, ready=369, wait=45, ours=129, bad=dict(lt95=11, gt105=43, null=10)),
    'survey': dict(done=26, ready=49, wait=16, ours=16, bad=dict(lt95=1, gt105=2, null=1)),
    'safety': dict(done=152, ready=208, wait=38, ours=79, bad=dict(lt95=9, gt105=49, null=5)),
    'ugsafety': dict(done=1, ready=20, wait=0, ours=7, bad=dict(lt95=0, gt105=1, null=0)),
}
NOTE = {
'cm': dict(
 judge="""- **실전에서 쓸 만한 것: 고래 제시값을 그대로 쓰는 것.** 고래 제시 51건의 배율은 **1.60배**(95% 구간 1.32~1.90)로, 같은 공고에서 무작위로 냈을 때(1.07배)보다 분명히 높다. 우리 실제 투찰(대부분 고래 제시값과 같음 — 49/50건)도 1.50배다.
- 고래 없이 정한다면 네 분야를 합친 고정값 **99.05**(report.md 표 — 뒤 6개월 1.26배 · 뒤 12개월 1.14배)를 쓴다. 이 분야만 따로 고른 값(아래 꼬리 98.65 · 위 꼬리 100.75)은 뒤 기간에서 무너져(착시) 쓰지 않는다.
- **고정 업체 공략은 이 분야에서 가장 그럴듯하지만 검증이 안 됐다.** 고정 업체가 9곳으로 네 분야 중 가장 많다. 그 공고에 온 고정 업체를 알고 바로 아래(−0.005)에 놓으면 1.6~1.7배가 나온다. 다만 뒤 기간 공고가 5건뿐이어서 판단할 수 없다.
- 뒤 기간(2026-06-15 이후) 이 분야 결과가 8건뿐이다. 새로 분야에 넣은 공고(교통안전시설 · 기계시설 · 조경공사 건설사업관리)와 결과를 아직 받지 못한 125건이 들어오면 다시 돌린다.""",
 risk="- 고정 업체 9곳 중 G07 · G04 · G10 은 해마다 값을 크게 옮겼다(월별 표). 늘 같은 자리를 지키는 곳은 G14(100.45~100.51) · G05(100.13, 한 달만 100.63)이다."),
'design': dict(
 judge="""- **실전: 고래 제시값**(47건 1.36배, 95% 구간 1.09~1.69 · 무작위 0.97배). 뒤 12개월 기준으로 나눠도 뒤 기간 1.44배(27건)로 유지된다.
- 고래 없이 정한다면 아래 꼬리 **99.05~99.3**(뒤 6개월 1.35배 · 95% 구간 0.97~1.94)이다. 그러나 앞 24 / 뒤 12 나눔에서는 99.3이 0.90배로 무너졌다. 그래서 네 분야 공통 99.05 를 권한다.
- **승우가 든 「100.501 업체」(이 보고서의 G14)는 그 바로 앞이 유리한 자리가 아니었다.** 앞 기간에 G14가 온 공고에서 100.49에 놓았다면 배율은 0.66배였다. 뒤 기간에는 0.89배(10건)와 0.74배(전체)였다.
  - 그 자리 바로 아래(0.02 안)에 다른 업체가 이미 서 있는 공고가 33%였다.
  - 실제 사정률 a 가 100.5 근처까지 올라와야 그 자리가 의미가 있는데, a 는 100.5를 넘는 일이 드물다(a 평균 99.9).
- 위 꼬리(101.6)는 앞 기간 1.07배에서 뒤 기간 0.70배로 떨어졌다. 100.8~101.3 이 비어 있는 공고는 15~21%뿐이다.""",
 risk="- G05(100.131)는 15개월 중 14개월 같은 값을 썼다(2025-11 한 달만 100.631). 이 분야에서 가장 단단한 「고정 업체」지만, 그 바로 아래도 뒤 기간 0.46배였다."),
'survey': dict(
 judge="""- **판단 보류.** 결과가 26건(앞 22 · 뒤 4)뿐이다. 이 분야에서 나온 배율은 모두 95% 구간이 0.2~2.1로 넓어 아무 것도 말할 수 없다.
- 고래 제시값 13건은 1.25배(0.75~1.80)였다. 다른 분야와 같은 방향이지만 표본이 작다.
- 결과 대기 49건 · 진행 16건이 들어오면 다시 돌린다. 그때까지는 고래 제시값 또는 네 분야 공통 99.05.""",
 risk="- 유일한 고정 업체 G02 는 100.52 → 99.54 → 99.82 로 해마다 값을 바꿨다."),
'safety': dict(
 judge="""- **실전: 고래 제시값**(71건 1.47배, 95% 구간 1.12~1.83 · 무작위 0.97배). 앞 24 / 뒤 12 로 나눠도 뒤 기간 1.43배(70건)로 유지된다.
- 고래 없이 정한다면 아래 꼬리 **99.2** 이다. 두 나눔 모두 뒤 기간에서 비슷하게 나왔다(1.26배 · 1.20배). 다만 95% 구간이 1을 조금 포함한다(0.83~1.81 · 0.92~1.52).
- **고정 업체 공략은 효과가 없다.**
  - 실제로 온 고정 업체와 그 투찰값까지 다 안다고 보면 1.4~1.6배가 나온다(뒤 12개월 1.52배, 95% 구간 1.21~1.86).
  - 그러나 「누가 오는지만 알고 그 업체 값 바로 아래」에 놓으면 1.0~1.16배로 무작위와 같다.
  - 이득은 경쟁사 전체 투찰을 아는 데서 나오고, 고정 업체 하나의 자리에서 나오지 않는다.
- G13(99.73, 참여율 89%)은 앞 기간 낙찰이 기대의 1.64배인 좋은 자리였다. 하지만 그 바로 아래 0.02 안에 다른 업체가 이미 있는 공고가 52%다. 같은 전략을 쓰는 업체가 이미 있는 것으로 보인다. 그 자리(99.72)의 뒤 기간 배율은 1.09배였다.
- 위 꼬리(101.65)는 앞 1.13배 → 뒤 0.93배(착시). 100.8~101.3 이 비어 있는 공고는 6~8%뿐이다.""",
 risk="- G08(98.92)은 2026-06 이후 99.07 → 99.24 → 100.29 로 자리를 옮기고 있다. G13(19개월) · G16(100.41, 18개월)은 거의 같은 값을 지킨다.\n- 같은 날 3건 이상 나온 날이 뒤 기간에 3번(9건) 있었다. 같은 값으로 모두 냈을 때 「전부 꽝」 확률은 0.929, 공고마다 ±0.1 흩었을 때는 0.921로 거의 같다. 공고마다 실제 사정률을 따로 뽑기 때문이다. 흩는 것보다 각 공고에서 좋은 자리에 놓는 것이 중요하다."),
'ugsafety': dict(
 judge="""- **새 분야라 결과가 아직 1건뿐이다.** 분야 공고 21건 중 20건은 「결과 받을 차례(ready)」이고, 우리 투찰 7건이 모두 이 분야다.
- 36개월 업체 투찰은 새벽 예약이 받는다. 다 받은 뒤 아래 「다시 돌리는 명령」으로 같은 표를 만든다.
- 그때까지는 고래 제시값을 쓴다. 다른 네 분야에서 고래 제시값은 모두 1.25~1.6배였다.""",
 risk="- 지하안전평가는 등록 업체가 적어 공고당 참여 수가 적을 것으로 보인다. 그만큼 1/N 이 크고, 위치를 고르는 효과도 다른 분야와 다를 수 있다. 자료가 모이면 확인한다."),
}
def fr(x): return '—' if x is None else ('%.2f' % x)
def ci(c): return '—' if not c or c[0] is None else '%.2f~%.2f' % (c[0], c[1])
def row(name, x, s_tr, s_te, ill=None, tr_n=None):
    tr = s_tr['ratio'] if s_tr else None
    return '| %s | %s | %s | %s | %s | %s | %s |' % (name, x if x is not None else '—', fr(tr), fr(s_te['ratio']), ci(s_te['ci']), s_te['n'], '착시' if ill else '')
def table(R):
    o = ['| 전략 | x | 앞 기간 배율 | 뒤 기간 배율 | 뒤 95% 구간 | 뒤 공고 수 | 표시 |', '|---|---|---|---|---|---|---|']
    o.append(row('무작위(99~101 균등)', None, R['random']['train'], R['random']['test']))
    o.append(row('② 아래 꼬리(97.5~99.3 중 앞 기간 최적)', R['low']['x'], R['low']['train'], R['low']['test'], R['low'].get('illusion')))
    o.append(row('③ 위 꼬리(100.6~101.9 중 앞 기간 최적)', R['high']['x'], R['high']['train'], R['high']['test'], R['high'].get('illusion')))
    o.append(row('참고: 전 구간 최적 고정값', R['anyfixed']['x'], R['anyfixed']['train'], R['anyfixed']['test'], R['anyfixed'].get('illusion')))
    f5 = R['fixed']['0.005']
    o.append(row('① 고정 업체 (가) 상한 — 온 업체·그 투찰값을 앎, δ 0.005 (그 업체가 온 공고만)', '공고마다', None, f5['upper_on_notices_with_fixed']))
    o.append(row('① 고정 업체 (가-2) 누가 오는지만 앎, δ 0.005 (같은 공고)', '공고마다', None, f5['presence_on_notices_with_fixed']))
    o.append(row('  └ 같은 공고 무작위', None, None, f5['presence_random_same']))
    if 'practical' in f5:
        p = f5['practical']
        o.append(row('① 고정 업체 (나) 실전 — 참여율 높은 업체 %s 값 − 0.005' % p['firm'], p['x'], p['train'], p['test']))
    o.append(row('조합(낙찰방식 묶음별로 ①②③ 중 앞 기간 최적)', ' / '.join('%s %s' % (k, v) for k, v in R['combo']['xs'].items()), R['combo']['train'], R['combo']['test'], R['combo'].get('illusion')))
    o.append(row('참고 상한: 경쟁사 투찰을 다 안다면(개찰 전엔 불가)', '공고마다', None, R['oracle_test']))
    return '\n'.join(o)
def golae(R):
    g = R['golae']; ou = R['ours_actual']
    return '\n'.join([
        '| 값 | 공고 수 | 배율 | 95% 구간 | 같은 공고 무작위 |', '|---|---|---|---|---|',
        '| 고래 제시 사정률(전 기간) | %d | %s | %s | %s |' % (g['n'], fr(g['all']['ratio']), ci(g['all']['ci']), fr(g['random_same']['ratio'])),
        '| 고래 제시 — 앞 기간 / 뒤 기간 | %d / %d | %s / %s | 뒤 %s | |' % (g['train']['n'], g['test']['n'], fr(g['train']['ratio']), fr(g['test']['ratio']), ci(g['test']['ci'])),
        '| 우리 실제 투찰(전 기간) | %d | %s | %s | %s |' % (ou['n'], fr(ou['all']['ratio']), ci(ou['all']['ci']), fr(ou['random_same']['ratio'])),
        '', '- 고래 제시값 사분위: %s · 우리 투찰이 고래 제시값과 같았던 공고 %d / %d' % (g['sugg_quartiles'], g['ours_eq_sugg'], g['ours_with_sugg']),
        '- 제시값 바로 아래 0.05 안에 경쟁사가 없던 비율 %s (99~101 아무 자리 평균 %s)' % (fr(g['gap_below_empty']), fr(g['gap_below_empty_random']))])
def firms(R):
    o = ['| 업체 | 앞 기간 투찰 | 표준편차 | 튀는 값 뺀 퍼짐(MAD) | 주로 쓰는 값 | 참여율 | 앞 기간 낙찰 / 기대 | 배율 | 바로 아래 0.02 에 다른 업체 | 그 값 −0.01 앞 기간(온 공고) | 뒤 기간(온 공고) |',
         '|---|---|---|---|---|---|---|---|---|---|---|']
    for h, v in sorted(R['fixed_firms'].items(), key=lambda t: -t[1]['part']):
        a = v['at_v_minus_001']
        o.append('| %s | %d | %.3f | %.3f | %.3f | %.0f%% | %d / %.2f | %s | %.0f%% | %s | %s (%d건) |' % (h, v['n'], v['sd'], v['mad_sd'], v['v'], v['part'] * 100, v['wins'], v['expected'], fr(v['win_ratio']),
                 (v['front_taken'] or 0) * 100, fr(a['train_present']['ratio']), fr(a['test_present']['ratio']), a['test_present']['n']))
    return '\n'.join(o) if R['fixed_firms'] else '(조건에 맞는 업체 없음)'
def deltas(R):
    o = ['| δ | (가) 상한 | (가-2) 누가 오는지만 | (나) 실전 x | (나) 앞 | (나) 뒤 |', '|---|---|---|---|---|---|']
    for dlt, e in R['fixed'].items():
        p = e.get('practical', {})
        o.append('| %s | %s | %s | %s | %s | %s |' % (dlt, fr(e['upper_on_notices_with_fixed']['ratio']), fr(e['presence_on_notices_with_fixed']['ratio']), p.get('x', '—'),
                 fr(p.get('train', {}).get('ratio')), fr(p.get('test', {}).get('ratio'))))
    return '\n'.join(o)
def drift(fld):
    dd = d['drift'].get(fld, {})
    if not dd: return '(해당 업체 없음)'
    o = ['| 업체 | 달 수 | 값 범위 | 월별 중앙값 |', '|---|---|---|---|']
    for h, m in dd.items():
        vs = [v[0] for v in m.values()]
        o.append('| %s | %d | %.3f~%.3f | %s |' % (h, len(m), min(vs), max(vs), ' · '.join('%s %.3f' % (k[2:], v[0]) for k, v in m.items())))
    return '\n'.join(o)
for fld in ['cm', 'design', 'survey', 'safety', 'ugsafety']:
    M = d['results']['main'][fld]; A = d['results']['aux'][fld]; D = DATA[fld]; N = NOTE[fld]
    o = ['# 입찰관리 price-r2 — %s' % NAMES[fld], '',
         '> 요약·방법·용어는 [report.md](report.md). 배율 = Σ(낙찰 확률) ÷ Σ(1/N) — 1.0 이면 「1/N 과 같음」, 1.2 면 평균 낙찰 확률이 20% 높음.', '',
         '## ① 대조·보정·점검', '',
         '- 이 분야 공고: 결과 받음 %d · 결과 받을 차례 %d · 결과 기다림 %d (2026-12-15). 이번 분석은 결과를 받은 공고만 썼다.' % (D['done'], D['ready'], D['wait']),
         '- 고래 표의 우리 부산 투찰 중 이 분야: %d건.' % D['ours'],
         '- 투찰 사정률 95~105 밖: 95 미만 %d줄 · 105 초과 %d줄 · 계산 못 함 %d줄. 업체 습관 통계에서만 뺐다. 낙찰 확률 계산에는 그대로 두었다(95 미만은 늘 하한 미달, 105 초과는 늘 우리보다 위라 결과에 영향 없음).' % (D['bad']['lt95'], D['bad']['gt105'], D['bad']['null']),
         '']
    if 'curve' not in M:
        o += ['## ② ~ ⑤', '', '결과를 받은 공고가 %d건(앞 %d · 뒤 %d)뿐이라 계산하지 않았다.' % (M['n_train'] + M['n_test'], M['n_train'], M['n_test']), '', '### 판단', '', N['judge'], '', '### 주의', '', N['risk'], '']
    else:
        o += ['## ② 방법', '', '- report.md 「2. 방법」과 같다. 앞 기간 = 2026-06-14 까지(%d건), 뒤 기간 = 그 뒤(%d건). 보조로 2025-12-14 에서 나눈 앞 %d · 뒤 %d.' % (M['n_train'], M['n_test'], A['n_train'], A['n_test']),
              '- 이 분야 Σ1/N: 앞 %.2f · 뒤 %.2f(= 1/N 만큼 낙찰된다면 뒤 기간 기대 낙찰 %.2f건). 10~20%% 차이를 가르기에는 작은 표본이다. 95%% 구간을 같이 볼 것.' % (M['sumB1_train'], M['sumB1_test'], M['sumB1_test']), '',
              '## ③ 전략별 배율', '', '### 앞 기간 → 뒤 6개월(주)', '', table(M), '', '### 앞 기간 → 뒤 12개월(보조)', '', table(A), '',
              '「착시」 = 앞 기간 1.1배 이상이었는데 뒤 기간에 1.0배와 무작위 중 큰 쪽보다 낮아진 것.', '',
              '![%s x 곡선](figs/px_%s.svg)' % (NAMES[fld], fld), '',
              '그림: 97.5~102.0 을 0.05 간격으로, 그 x 에 늘 냈을 때의 배율. 파랑 = 앞 기간, 주황 = 뒤 기간, 점선 = 무작위.', '',
              '- 100.8~101.3 에 경쟁사가 아무도 없던 공고: 앞 %.0f%% · 뒤 %.0f%%' % (M['high_gap_empty']['train'] * 100, M['high_gap_empty']['test'] * 100), '',
              '### 고래 제시값 · 우리 실제 투찰', '', golae(M), '',
              '### ① 고정 업체(앞 기간 투찰 10건 이상 · 튀는 값 뺀 퍼짐 ≤ 0.05%%p) — %d곳 / 10건 이상 업체 %d곳' % (M['fixed_def']['n_fixed'], M['fixed_def']['n_firms_10plus']), '',
              '- 기준별 업체 수: 표준편차 ≤ 0.05 → %d · ≤ 0.10 → %d · MAD ≤ 0.03 → %d · MAD ≤ 0.10 → %d. 표준편차 기준으로는 거의 남지 않는다. 늘 같은 값을 쓰다가 가끔 크게 다른 값을 내는 업체가 많기 때문이다. 그래서 튀는 값에 흔들리지 않는 MAD(중앙값 절대편차 × 1.4826)를 썼다.' % (M['fixed_def']['n_sd005'], M['fixed_def']['n_sd010'], M['fixed_def']['n_mad003'], M['fixed_def']['n_mad010']),
              '- 「앞 기간 낙찰 / 기대」 = 그 업체가 실제로 1순위가 된 수 ÷ Σ(1/참여 수). 1보다 크면 원래 유리한 자리다.', '', firms(M), '',
              'δ 비교(뒤 6개월):', '', deltas(M), '',
              '정확한 분포(예비가격 1365 조합) 보조 — 뒤 12개월: %s' % json.dumps(A.get('exact_test'), ensure_ascii=False), '',
              '## ④ 실전 판단과 쓰는 법', '', N['judge'], '',
              '## 주의할 점', '', N['risk'], '- 우리가 어떤 업체 바로 아래에 서기 시작하면 그 업체가 자리를 옮길 수 있다. 이번 자료로는 알 수 없다.', '',
              '### 고정 업체 월별 값', '', drift(fld), '']
    o += ['## ⑤ 2단계(화면에 공고별 추천 위치)', '', '- report.md 「5. 2단계 판단」을 따른다. 이 분야만의 고정 업체 자리 추천은 만들지 않는다.', '']
    open(os.path.join(H, fld + '.md'), 'w', encoding='utf-8', newline='\n').write('\n'.join(o))
print('ok')
