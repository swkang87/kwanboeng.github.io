# 입찰관리 price-r4 — price-r2 06_analysis.py 를 늘어난 자료로(나눔 3가지 · 99.05 고정 · 다섯 분야 합침 · 고래 − 최선 차이 구간)
# 바뀐 곳: --cut3 · 'x9905' · POOLED 다섯 분야 · golae_vs 짝 부트스트랩. 나머지는 price-r2 와 같음.
#
# 입력: 05_export.sql 결과(한 줄 = 공고 하나, 앞의 'N|' 뗀 것) — 저장소 밖에 둔다(공고번호·업체 해시·우리 투찰).
# 실행: python 06_analysis.py <notices.txt> <results 폴더> [--cut 2026-06-14] [--cut2 2025-12-15]
#
# 방법
#   a(실제 사정률) = 예정가격 ÷ 기초금액 × 100. 우리 투찰 사정률 x 는 x ≥ a 일 때만 하한을 넘는다.
#   a 의 분포 = 그 공고 예가 범위(±2 · ±3)를 15칸으로 나눠 칸마다 하나씩 뽑은 15개 예비가격 중 4개 평균(몬테카를로 40만 번).
#   P(x) = P(c↓ < a ≤ x) ÷ (1 + x 와 같은 값의 경쟁사 수)   c↓ = x 바로 아래 경쟁사 투찰(없으면 −∞)
#          경쟁사 = 우리를 뺀 유효 투찰(정상 · 하한 미달 · 예가초과) 전부, 실제 값 그대로. 1순위 적격 탈락은 없음(price-r1 0%).
#   기준선 B1 = 1/(경쟁사 수 + 1) · B2 = x 를 99~101 균등으로 냈을 때의 P 평균.
#   배율 = Σ P ÷ Σ B1 (분야·기간별), 95% 구간 = 공고를 다시 뽑는 부트스트랩 1000번.
#   보조: 예비가격 15개 값이 있는 공고는 1365가지 조합으로 정확한 분포(개찰 전에는 모르는 값 — 주 지표 아님).
import sys, json, math, random, bisect, statistics as st, os
from collections import defaultdict, Counter
from itertools import combinations

args = sys.argv[1:]
src, outdir = args[0], args[1]
def opt(name, dflt):
    return args[args.index(name) + 1] if name in args else dflt
CUT = opt('--cut', '2026-06-14')
CUT2 = opt('--cut2', '2025-12-15')
CUT3 = opt('--cut3', '2025-06-15')
SPLITS = [('main', CUT), ('aux', CUT2), ('aux2', CUT3)]
SEED = 20261215
FIELDS = ['cm', 'design', 'survey', 'safety', 'ugsafety']
os.makedirs(outdir, exist_ok=True)

# ── 입력 ─────────────────────────────────────────────────────
N = []
for line in open(src, encoding='utf-8'):
    f = line.rstrip('\n').split('|')
    if len(f) < 13: continue
    prices = []
    if f[11]:
        for p in f[11].split(';'):
            s, v, d = p.split(':'); prices.append((int(s), float(v), d == '1'))
    bids = []
    for b in f[12].split(';') if f[12] else []:
        h, r, o = b.split(':'); bids.append((h, float(r), o == '1'))
    lo = float(f[5]) if f[5] else None; hi = float(f[6]) if f[6] else None
    rng = round(max(100 - lo, hi - 100)) if lo is not None else 2
    comp = sorted(r for h, r, o in bids if not o)
    ours = [r for h, r, o in bids if o]
    N.append(dict(no=f[0], field=f[1], tier=f[2], day=f[3], a=float(f[4]), rng=rng, base=int(f[7]), lwlt=float(f[8]),
                  nbid=int(f[9]), sugg=float(f[10]) if f[10] else None, prices=prices, bids=bids, comp=comp, ours=ours[0] if ours else None,
                  ncomp=int(f[9]) - (1 if ours else 0)))
print('공고', len(N), Counter(n['field'] for n in N))

# ── a 분포(범위별 몬테카를로) ──────────────────────────────────
rnd = random.Random(SEED)
SIM = {}
def SEGMENTS(r):
    if r >= 3: return [(-r + r / 8 * k, -r + r / 8 * (k + 1)) for k in range(8)] + [(r / 7 * k, r / 7 * (k + 1)) for k in range(7)]
    return [(-r + 2 * r / 15 * k, -r + 2 * r / 15 * (k + 1)) for k in range(15)]
for r in sorted(set(n['rng'] for n in N)):
    xs = []
    # 예비가격 만드는 방식(2026-12-15 예비가격 356건으로 확인): ±3 = 아래 8칸(−3~0) · 위 7칸(0~+3)에 하나씩(320/320 일치, 15개 평균 −0.10)
    #                                                   ±2 = 15칸 같은 폭에 하나씩(34/36 일치). 뽑힌 4개는 값 순위와 무관(고름).
    segs = SEGMENTS(r)
    for _ in range(400000):
        pr = [100 + lo + (hi - lo) * rnd.random() for lo, hi in segs]
        xs.append(sum(rnd.sample(pr, 4)) / 4)
    xs.sort(); SIM[r] = xs
def Fsim(r, x):
    xs = SIM[r]; return bisect.bisect_right(xs, x) / len(xs)
def Fexact_factory(prices):
    vals = [v for s, v, d in prices]
    if len(vals) != 15: return None
    ms = sorted(sum(c) / 4 for c in combinations(vals, 4))
    return lambda x: bisect.bisect_right(ms, x) / len(ms)
for n in N:
    n['Fx'] = Fexact_factory(n['prices']) if n['prices'] else None

# 모형 확인: PIT(F(a)) 십분위 — 고르면 모형이 맞음
pit = Counter(min(9, int(Fsim(n['rng'], n['a']) * 10)) for n in N)
chi = sum((pit[i] - len(N) / 10) ** 2 / (len(N) / 10) for i in range(10))
sim_sd = {r: st.pstdev(SIM[r][::50]) for r in SIM}
obs_sd = {r: st.pstdev([n['a'] for n in N if n['rng'] == r]) for r in SIM}
obs_mean = {r: st.mean([n['a'] for n in N if n['rng'] == r]) for r in SIM}
# 예비가격이 15칸에 하나씩인지
seg_ok = sum(1 for n in N if len(n['prices']) == 15 and all(100 + a0 - 1e-6 <= v <= 100 + b0 + 1e-6 for (a0, b0), v in zip(SEGMENTS(n['rng']), sorted(v for s, v, d in n['prices']))))
model = dict(pit_deciles=[pit[i] for i in range(10)], chi2_df9=round(chi, 2), chi2_crit_95=16.92, sim_sd=sim_sd, obs_sd=obs_sd, obs_mean=obs_mean,
             n_by_range={r: sum(1 for n in N if n['rng'] == r) for r in SIM}, prices15_fit_segments=seg_ok,
             with_prices=sum(1 for n in N if len(n['prices']) == 15))

# ── P(x) ─────────────────────────────────────────────────────
def P(n, x, exact=False):
    c = n['comp']
    i = bisect.bisect_left(c, x)          # c[i-1] < x
    j = bisect.bisect_right(c, x)         # 같은 값 = c[i:j]
    F = n['Fx'] if exact and n['Fx'] else (lambda t: Fsim(n['rng'], t))
    lowF = F(c[i - 1]) if i > 0 else 0.0
    return max(0.0, F(x) - lowF) / (1 + (j - i))
def B1(n): return 1.0 / (n['ncomp'] + 1)
RGRID = [99 + k * 0.005 for k in range(401)]
for n in N:
    n['B1'] = B1(n)
    n['B2'] = sum(P(n, x) for x in RGRID) / len(RGRID)

def period(n, cut): return 'train' if n['day'] < cut else 'test'
def ratio(ns, key):
    sp = sum(key(n) for n in ns); sb = sum(n['B1'] for n in ns)
    return sp / sb if sb else None
def boot(ns, key, reps=1000, seed=SEED):
    if len(ns) < 2: return [None, None]
    r = random.Random(seed); vals = []
    pk = [key(n) for n in ns]; bk = [n['B1'] for n in ns]; m = len(ns)
    for _ in range(reps):
        idx = [r.randrange(m) for _ in range(m)]
        sb = sum(bk[i] for i in idx); vals.append(sum(pk[i] for i in idx) / sb if sb else 0)
    vals.sort(); return [round(vals[int(reps * 0.025)], 3), round(vals[int(reps * 0.975) - 1], 3)]
def summ(ns, key):
    return dict(n=len(ns), sumP=round(sum(key(n) for n in ns), 3), sumB1=round(sum(n['B1'] for n in ns), 3),
                ratio=None if not ns else round(ratio(ns, key), 3), ci=boot(ns, key))

GRID = [round(97.5 + k * 0.05, 2) for k in range(91)]     # 97.50 ~ 102.00
LOW = [x for x in GRID if x <= 99.3]
HIGH = [x for x in GRID if 100.6 <= x <= 101.9]
for n in N:
    n['curve'] = {x: P(n, x) for x in GRID}

# ── 고정 업체 ────────────────────────────────────────────────
def fixed_firms(ns, sd_max=0.05, min_n=10):
    by = defaultdict(list); seen = defaultdict(set)
    for n in ns:
        for h, r, o in n['bids']:
            if not o and 95 <= r <= 105: by[h].append(r); seen[h].add(n['no'])
    out = {}
    for h, rs in by.items():
        if len(rs) >= min_n:
            sd = st.pstdev(rs)
            # 가장 자주 쓴 값(0.01 단위 묶음)과 그 묶음 안 중앙값
            mode = Counter(round(r, 2) for r in rs).most_common(1)[0][0]
            near = [r for r in rs if abs(r - mode) <= 0.02]
            med = st.median(rs); mad = 1.4826 * st.median([abs(r - med) for r in rs])
            out[h] = dict(n=len(rs), sd=round(sd, 4), mad_sd=round(mad, 4), median=round(med, 4), mode=mode, v=round(st.median(near), 4),
                          share_mode=round(len(near) / len(rs), 3), part=round(len(seen[h]) / len(ns), 3), fixed=mad <= sd_max)
    return out
def winner(n):
    # 실제 낙찰(정상 중 최저) — 우리 포함 실제 그대로
    valid = sorted((r, h) for h, r, o in n['bids'] if r >= n['a'])
    return valid[0][1] if valid else None

RESULTS = {}; PER_NOTICE = []
DELTAS = [0.001, 0.005, 0.01, 0.02]
for cutname, cut in SPLITS:
    res = {}
    for fld in FIELDS:
        ns = [n for n in N if n['field'] == fld]
        tr = [n for n in ns if period(n, cut) == 'train']; te = [n for n in ns if period(n, cut) == 'test']
        R = dict(n_train=len(tr), n_test=len(te), sumB1_train=round(sum(n['B1'] for n in tr), 3), sumB1_test=round(sum(n['B1'] for n in te), 3))
        if len(tr) < 5 or len(te) < 2:
            R['note'] = '자료가 너무 적어 계산하지 않음'; res[fld] = R; continue
        # 기준: 무작위
        R['random'] = dict(train=summ(tr, lambda n: n['B2']), test=summ(te, lambda n: n['B2']))
        # 전체 곡선
        R['curve'] = {str(x): [round(ratio(tr, lambda n: n['curve'][x]), 3), round(ratio(te, lambda n: n['curve'][x]), 3)] for x in GRID}
        # ② 아래 꼬리 · ③ 위 꼬리 · 전 구간 최적(참고)
        def best(xs): return max(xs, key=lambda x: ratio(tr, lambda n: n['curve'][x]))
        for name, xs in [('low', LOW), ('high', HIGH), ('anyfixed', GRID)]:
            x = best(xs)
            R[name] = dict(x=x, train=summ(tr, lambda n, x=x: n['curve'][x]), test=summ(te, lambda n, x=x: n['curve'][x]))
        R['x9905'] = dict(x=99.05, train=summ(tr, lambda n: n['curve'][99.05]), test=summ(te, lambda n: n['curve'][99.05]))
        # 위 꼬리 빈 구간(100.8~101.3)
        R['high_gap_empty'] = dict(train=round(sum(1 for n in tr if not any(100.8 <= c <= 101.3 for c in n['comp'])) / len(tr), 3),
                                   test=round(sum(1 for n in te if not any(100.8 <= c <= 101.3 for c in n['comp'])) / len(te), 3))
        # ① 고정 업체
        ff = fixed_firms(tr)
        fixed = {h: v for h, v in ff.items() if v['fixed']}
        R['fixed_def'] = dict(min_bids=10, rule='중앙값 절대편차×1.4826 ≤ 0.05%p(튀는 값 몇 개에 흔들리지 않는 퍼짐)', n_firms_10plus=len(ff), n_fixed=len(fixed),
                              n_sd005=sum(1 for v in ff.values() if v['sd'] <= 0.05), n_sd010=sum(1 for v in ff.values() if v['sd'] <= 0.10),
                              n_mad003=sum(1 for v in ff.values() if v['mad_sd'] <= 0.03), n_mad010=sum(1 for v in ff.values() if v['mad_sd'] <= 0.10))
        # 고정 업체 확인: 앞 기간 실제 낙찰 몫 vs Σ1/N, 바로 앞자리(0.02 안)에 다른 업체가 붙은 비율
        fcheck = {}
        for h, v in fixed.items():
            mine = [n for n in tr if any(b[0] == h for b in n['bids'])]
            wins = sum(1 for n in mine if winner(n) == h)
            exp = sum(1.0 / n['nbid'] for n in mine)
            stuck = sum(1 for n in mine if any(b[0] != h and v['v'] - 0.02 <= b[1] < v['v'] for b in n['bids']))
            te_in = [n for n in te if any(b[0] == h for b in n['bids'])]
            x01 = v['v'] - 0.01
            fcheck[h] = dict(v, wins=wins, expected=round(exp, 2), win_ratio=round(wins / exp, 2) if exp else None,
                             front_taken=round(stuck / len(mine), 3) if mine else None,
                             # 그 업체 값 − 0.01 에 놓았을 때: 앞 기간(그 업체가 온 공고) / 뒤 기간(온 공고 · 전체)
                             at_v_minus_001=dict(x=round(x01, 4), train_present=summ(mine, lambda n, x=x01: P(n, x)),
                                                 test_present=summ(te_in, lambda n, x=x01: P(n, x)), test_all=summ(te, lambda n, x=x01: P(n, x))))
        R['fixed_firms'] = fcheck
        # (가) 상한: 그 공고에 실제로 온 고정 업체 중 가장 유리한 자리 / 없으면 무작위
        # (나) 실전: 참여율 높은(30% 이상, 없으면 상위 3) 고정 업체 중 앞 기간 배율이 가장 좋은 v−δ 하나(분야 고정값)
        R['fixed'] = {}
        for d in DELTAS:
            def up(n, d=d):
                c = [fixed[h]['v'] - d for h, r, o in n['bids'] if h in fixed and not o]
                return max((P(n, x) for x in c), default=None)
            hasf = [n for n in te if up(n) is not None]
            cands = sorted(fixed, key=lambda h: -fixed[h]['part'])
            cands = [h for h in cands if fixed[h]['part'] >= 0.3] or cands[:3]
            pick = max(cands, key=lambda h: ratio(tr, lambda n, x=fixed[h]['v'] - d: P(n, x)), default=None)
            # (가-2) 누가 오는지만 안다고 보고(그 업체들의 이번 투찰 값은 모름): 온 고정 업체 중 앞 기간 「그 업체가 온 공고」 배율이 가장 높은 업체의 v−δ
            trp = {h: ratio([n for n in tr if any(b[0] == h for b in n['bids'])] or tr, lambda n, x=fixed[h]['v'] - d: P(n, x)) for h in fixed}
            def pres(n, d=d):
                c = [h for h, r, o in n['bids'] if h in fixed and not o]
                if not c: return None
                h = max(c, key=lambda h: trp[h]); return P(n, fixed[h]['v'] - d)
            entry = dict(upper_on_notices_with_fixed=summ(hasf, lambda n: up(n)),
                         presence_on_notices_with_fixed=summ(hasf, lambda n: pres(n)),
                         presence_random_same=summ(hasf, lambda n: n['B2']),
                         upper_all=summ(te, lambda n: up(n) if up(n) is not None else n['B2']))
            if pick:
                x = round(fixed[pick]['v'] - d, 4)
                entry['practical'] = dict(firm=pick, x=x, part=fixed[pick]['part'],
                                          train=summ(tr, lambda n, x=x: P(n, x)), test=summ(te, lambda n, x=x: P(n, x)))
            R['fixed'][str(d)] = entry
        # 조합: 낙찰방식 묶음별로 앞 기간에 가장 좋은 전략(① 실전 δ=0.005 · ② · ③)을 고름
        opts = {'low': R['low']['x'], 'high': R['high']['x']}
        if 'practical' in R['fixed']['0.005']: opts['fixed'] = R['fixed']['0.005']['practical']['x']
        choice = {}
        for t in set(n['tier'] for n in ns):
            trt = [n for n in tr if n['tier'] == t] or tr
            choice[t] = max(opts, key=lambda k: ratio(trt, lambda n, x=opts[k]: P(n, x)))
        R['combo'] = dict(choice=choice, xs=opts,
                          train=summ(tr, lambda n: P(n, opts[choice[n['tier']]])), test=summ(te, lambda n: P(n, opts[choice[n['tier']]])))
        # 참고 상한: 경쟁사 투찰을 다 안다면(개찰 전엔 불가) 98.5~101.5 중 가장 좋은 자리
        OR = [round(98.5 + k * 0.01, 2) for k in range(301)]
        R['oracle_test'] = summ(te, lambda n: max(P(n, x) for x in OR))
        # 고래 제시값 · 우리 실제 투찰
        sg = [n for n in te + tr if n['sugg']]
        R['golae'] = dict(n=len(sg), all=summ(sg, lambda n: P(n, n['sugg'])), random_same=summ(sg, lambda n: n['B2']),
                          test=summ([n for n in sg if period(n, cut) == 'test'], lambda n: P(n, n['sugg'])),
                          train=summ([n for n in sg if period(n, cut) == 'train'], lambda n: P(n, n['sugg'])),
                          sugg_quartiles=[round(q, 3) for q in st.quantiles([n['sugg'] for n in sg], n=4)] if len(sg) >= 4 else None,
                          ours_eq_sugg=sum(1 for n in sg if n['ours'] is not None and abs(n['ours'] - n['sugg']) < 0.002),
                          ours_with_sugg=sum(1 for n in sg if n['ours'] is not None),
                          # 제시값 바로 아래 0.05 안에 경쟁사가 없는 비율(빈 자리를 고르는가)
                          gap_below_empty=round(sum(1 for n in sg if not any(n['sugg'] - 0.05 <= c < n['sugg'] for c in n['comp'])) / len(sg), 3) if sg else None,
                          gap_below_empty_random=round(st.mean(sum(1 for c0 in [99 + k * 0.01 for k in range(201)] if not any(c0 - 0.05 <= c < c0 for c in n['comp'])) / 201 for n in sg), 3) if sg else None)
        ow = [n for n in ns if n['ours'] is not None]
        R['ours_actual'] = dict(n=len(ow), all=summ(ow, lambda n: P(n, n['ours'])), random_same=summ(ow, lambda n: n['B2']))
        # 보조: 정확한 분포(1365 조합)
        ex = [n for n in te if n['Fx']]
        if ex:
            R['exact_test'] = dict(n=len(ex), random=round(ratio(ex, lambda n: sum(P(n, x, True) for x in RGRID[::4]) / len(RGRID[::4])), 3),
                                   low=round(ratio(ex, lambda n: P(n, R['low']['x'], True)), 3), high=round(ratio(ex, lambda n: P(n, R['high']['x'], True)), 3))
        # 착시 표시
        for k in ['low', 'high', 'anyfixed', 'combo']:
            tr_r = R[k]['train']['ratio']; te_r = R[k]['test']['ratio']; rr = R['random']['test']['ratio']
            R[k]['illusion'] = bool(tr_r and te_r is not None and tr_r >= 1.1 and te_r < max(1.0, rr))
        res[fld] = R
        if cutname == 'main':
            for n in ns:
                PER_NOTICE.append(dict(no=n['no'], field=fld, tier=n['tier'], day=n['day'], period=period(n, cut), ncomp=n['ncomp'],
                                       B1=round(n['B1'], 5), B2=round(n['B2'], 5),
                                       P_low=round(n['curve'][R['low']['x']], 5), P_high=round(n['curve'][R['high']['x']], 5),
                                       P_fixed=round(P(n, R['fixed']['0.005']['practical']['x']), 5) if 'practical' in R['fixed']['0.005'] else None,
                                       P_golae=round(P(n, n['sugg']), 5) if n['sugg'] else None))
    RESULTS[cutname] = res

# ── 네 분야 합쳐서(표본을 키워 구간을 좁힘) ─────────────────────
POOLED = {}
for cutname, cut in SPLITS:
    res = RESULTS[cutname]; flds = [f for f in FIELDS if 'curve' in res.get(f, {})]
    ns = [n for n in N if n['field'] in flds]
    tr = [n for n in ns if period(n, cut) == 'train']; te = [n for n in ns if period(n, cut) == 'test']
    out = dict(fields=flds, n_train=len(tr), n_test=len(te))
    out['random'] = dict(train=summ(tr, lambda n: n['B2']), test=summ(te, lambda n: n['B2']))
    for k in ['low', 'high', 'anyfixed', 'combo']:
        if k == 'combo':
            key = lambda n: P(n, res[n['field']]['combo']['xs'][res[n['field']]['combo']['choice'][n['tier']]])
        else:
            key = lambda n, k=k: n['curve'][res[n['field']][k]['x']]
        out[k + '_by_field_x'] = dict(train=summ(tr, key), test=summ(te, key))
    # 네 분야에 같은 x 하나
    xb = max(GRID, key=lambda x: ratio(tr, lambda n: n['curve'][x]))
    out['one_x'] = dict(x=xb, train=summ(tr, lambda n: n['curve'][xb]), test=summ(te, lambda n: n['curve'][xb]))
    xl = max(LOW, key=lambda x: ratio(tr, lambda n: n['curve'][x]))
    out['one_x_low'] = dict(x=xl, train=summ(tr, lambda n: n['curve'][xl]), test=summ(te, lambda n: n['curve'][xl]))
    out['x9905'] = dict(x=99.05, train=summ(tr, lambda n: n['curve'][99.05]), test=summ(te, lambda n: n['curve'][99.05]))
    out['curve'] = {str(x): [round(ratio(tr, lambda n: n['curve'][x]), 3), round(ratio(te, lambda n: n['curve'][x]), 3)] for x in GRID}
    # 고래 − 고래 없이 최선(같은 뒤 기간 · 고래 제시값 있는 공고): 짝 부트스트랩으로 배율 차이 구간
    sgt = [n for n in te if n['sugg']]
    def diff_ci(ns, ka, kb, reps=2000):
        r = random.Random(SEED); m = len(ns); vals = []
        pa = [ka(n) for n in ns]; pb = [kb(n) for n in ns]; bb = [n['B1'] for n in ns]
        for _ in range(reps):
            idx = [r.randrange(m) for _ in range(m)]; sb = sum(bb[i] for i in idx)
            vals.append((sum(pa[i] for i in idx) - sum(pb[i] for i in idx)) / sb)
        vals.sort(); return [round(vals[int(reps * 0.025)], 3), round(vals[int(reps * 0.975) - 1], 3)]
    if len(sgt) >= 5:
        kg = lambda n: P(n, n['sugg'])
        out['golae_vs'] = dict(n=len(sgt), golae=summ(sgt, kg), x9905=summ(sgt, lambda n: n['curve'][99.05]), one_x_low=summ(sgt, lambda n: n['curve'][xl]),
                               diff_vs_9905=dict(point=round(ratio(sgt, kg) - ratio(sgt, lambda n: n['curve'][99.05]), 3), ci=diff_ci(sgt, kg, lambda n: n['curve'][99.05])),
                               one_x=summ(sgt, lambda n: n['curve'][xb]), one_x_value=xb,
                               diff_vs_one_x=dict(point=round(ratio(sgt, kg) - ratio(sgt, lambda n: n['curve'][xb]), 3), ci=diff_ci(sgt, kg, lambda n: n['curve'][xb])),
                               diff_vs_one_x_low=dict(point=round(ratio(sgt, kg) - ratio(sgt, lambda n: n['curve'][xl]), 3), ci=diff_ci(sgt, kg, lambda n: n['curve'][xl])))
    sg = [n for n in te if n['sugg']]
    out['golae_test'] = dict(golae=summ(sg, lambda n: P(n, n['sugg'])), low_same=summ(sg, lambda n: n['curve'][res[n['field']]['low']['x']]), random_same=summ(sg, lambda n: n['B2']))
    POOLED[cutname] = out

# ── 고정 업체 월별 값(바뀐 적이 있는지) ───────────────────────
drift = {}
for fld in FIELDS:
    ns = [n for n in N if n['field'] == fld]
    ff = {h: v for h, v in fixed_firms(ns).items() if v['fixed'] or v['share_mode'] >= 0.6}
    top = sorted(ff, key=lambda h: -ff[h]['n'])[:8]
    d = {}
    for h in top:
        bym = defaultdict(list)
        for n in ns:
            for hh, r, o in n['bids']:
                if hh == h and 95 <= r <= 105: bym[n['day'][:7]].append(r)
        d[h] = {m: [round(st.median(v), 3), len(v)] for m, v in sorted(bym.items())}
    drift[fld] = d

# ── 같은 날 여러 공고(묶음) — 「전부 꽝」 위험 ────────────────
batch = {}
for fld in FIELDS:
    te = [n for n in N if n['field'] == fld and period(n, CUT) == 'test']
    days = defaultdict(list)
    for n in te: days[n['day']].append(n)
    big = [v for v in days.values() if len(v) >= 3]
    x = RESULTS['main'].get(fld, {}).get('anyfixed', {}).get('x')
    if not big or x is None: batch[fld] = dict(days_3plus=len(big)); continue
    same = [math.prod(1 - n['curve'][x] for n in g) for g in big]
    # 흩기: 공고마다 x−0.10 ~ x+0.10 를 고르게
    spread = []
    for g in big:
        k = len(g); xs = [round(x - 0.10 + 0.20 * i / max(1, k - 1), 3) for i in range(k)]
        spread.append(math.prod(1 - P(n, xi) for n, xi in zip(g, xs)))
    batch[fld] = dict(days_3plus=len(big), notices=sum(len(g) for g in big),
                      p_all_lose_same=round(st.mean(same), 4), p_all_lose_spread=round(st.mean(spread), 4),
                      exp_wins_same=round(sum(n['curve'][x] for g in big for n in g), 3),
                      exp_wins_spread=round(sum(P(n, xi) for g in big for n, xi in zip(g, [round(x - 0.10 + 0.20 * i / max(1, len(g) - 1), 3) for i in range(len(g))])), 3))

json.dump(dict(model=model, results=RESULTS, pooled=POOLED, drift=drift, batch=batch, cut=CUT, cut2=CUT2, cut3=CUT3,
               span=[min(n['day'] for n in N), max(n['day'] for n in N)]), open(os.path.join(outdir, 'p_all.json.tmp'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(PER_NOTICE, open(os.path.join(outdir, 'per_notice.json.tmp'), 'w', encoding='utf-8'), ensure_ascii=False)
print('끝')
