# 입찰관리 price-r4 — price-r3 06_r3.py 를 늘어난 자료로(반기별 두 회사 · 맨 아래 상위 10곳 · 자기 자리 이동 · 99.05 설명 확인 · 무리 바로 위 δ 0.01~0.3)
# 바뀐 곳: 맨 끝 「price-r4 추가」 묶음과 아래 꼬리 (다) δ 목록. 나머지는 price-r3 와 같음.
#
# 입력: 05_export.sql 결과(한 줄 = 공고 하나, 앞의 'N|' 뗀 것) — 저장소 밖(공고번호 · 업체 해시 · 우리 투찰)
#       공고번호|분야|낙찰방식|개찰일|a|예가 하한%|예가 상한%|하한율|지역(단독·묶음)|고래 제시|투찰(해시:사정률:우리:투찰시각 epoch;…)
# 실행: python 06_r3.py <notices.txt> <저장소 밖 출력 폴더> --firms <저장소 밖 firms.json> [--cut 2026-06-14] [--cut2 2025-12-15] [--perm 30]
# 출력(저장소 밖): r3_raw.json(업체 해시 그대로) — 07_r3_finalize.py 가 G 코드로 바꿔 저장소 results/ 에 씀
#
# 방법(price-r2 와 같음): P(x) = P(c↓ < a ≤ x) ÷ (1 + 같은 값 수), a 분포 = 예가 범위로 만든 15개 중 4개 평균(±3 = 아래 8칸 · 위 7칸).
#   배율 = Σ P ÷ Σ 1/(경쟁사 + 1). 전략의 값은 앞 기간에서만 정하고 뒤 기간에서 잰다.
import sys, json, math, random, bisect, statistics as st, os
from collections import defaultdict, Counter
from itertools import combinations

args = sys.argv[1:]
src, outdir = args[0], args[1]
def opt(name, dflt):
    return args[args.index(name) + 1] if name in args else dflt
CUT = opt('--cut', '2026-06-14'); CUT2 = opt('--cut2', '2025-12-15'); NPERM = int(opt('--perm', '30'))
SEED = 20261216
os.makedirs(outdir, exist_ok=True)
# 승우가 지정한 업체(해시 = md5(사업자번호) 앞 8자리)는 저장소 밖 파일에서 읽는다(--firms, 이름 · 해시는 저장소에 두지 않음)
#   {"pair": [해시, 해시], "lowtail": [[해시], [해시, 해시], …]}  — pair = 같은 회사로 알려진 두 곳, lowtail = 아래 꼬리 무리(묶은 것은 하나로 셈)
FIRMS = json.load(open(opt('--firms', ''), encoding='utf-8'))
PAIR = FIRMS['pair']; LOWT = FIRMS['lowtail']

# ── 입력 ─────────────────────────────────────────────────────
N = []
for line in open(src, encoding='utf-8'):
    f = line.rstrip('\n').split('|')
    if len(f) < 11: continue
    bids = []
    for b in f[10].split(';') if f[10] else []:
        h, r, o, t = b.split(':'); bids.append((h, float(r), o == '1', int(t) if t else None))
    lo = float(f[5]) if f[5] else None; hi = float(f[6]) if f[6] else None
    rng = round(max(100 - lo, hi - 100)) if lo is not None else 2
    ours = [r for h, r, o, t in bids if o]
    comp = sorted(r for h, r, o, t in bids if not o)
    N.append(dict(no=f[0], field=f[1], tier=f[2], day=f[3], q=f[3][:4] + 'Q' + str((int(f[3][5:7]) - 1) // 3 + 1), a=float(f[4]), rng=rng, lwlt=float(f[7]),
                  reg=f[8], sugg=float(f[9]) if f[9] else None, bids=bids, comp=comp, ours=ours[0] if ours else None, ncomp=len(comp),
                  by={h: r for h, r, o, t in bids if not o}, at={h: t for h, r, o, t in bids if not o}))
print('공고', len(N), Counter(n['field'] for n in N), '고래 제시', sum(1 for n in N if n['sugg']))

rnd = random.Random(SEED)
SIM = {}
def SEGMENTS(r):
    if r >= 3: return [(-r + r / 8 * k, -r + r / 8 * (k + 1)) for k in range(8)] + [(r / 7 * k, r / 7 * (k + 1)) for k in range(7)]
    return [(-r + 2 * r / 15 * k, -r + 2 * r / 15 * (k + 1)) for k in range(15)]
for r in sorted(set(n['rng'] for n in N)):
    xs = []
    segs = SEGMENTS(r)
    for _ in range(300000):
        pr = [100 + lo + (hi - lo) * rnd.random() for lo, hi in segs]
        xs.append(sum(rnd.sample(pr, 4)) / 4)
    xs.sort(); SIM[r] = xs
def F(n, x): xs = SIM[n['rng']]; return bisect.bisect_right(xs, x) / len(xs)
def Pc(n, comp, x):
    i = bisect.bisect_left(comp, x); j = bisect.bisect_right(comp, x)
    lowF = F(n, comp[i - 1]) if i > 0 else 0.0
    return max(0.0, F(n, x) - lowF) / (1 + (j - i))
def P(n, x): return Pc(n, n['comp'], x)
for n in N: n['B1'] = 1.0 / (n['ncomp'] + 1)
def period(n, cut): return 'train' if n['day'] < cut else 'test'
def boot(ns, pk, reps=1000, seed=SEED):
    if len(ns) < 2: return [None, None]
    r = random.Random(seed); vals = []; bk = [n['B1'] for n in ns]; m = len(ns)
    for _ in range(reps):
        idx = [r.randrange(m) for _ in range(m)]
        sb = sum(bk[i] for i in idx); vals.append(sum(pk[i] for i in idx) / sb if sb else 0)
    vals.sort(); return [round(vals[int(reps * 0.025)], 3), round(vals[int(reps * 0.975) - 1], 3)]
def summ(ns, key):
    pk = [key(n) for n in ns]; sb = sum(n['B1'] for n in ns)
    return dict(n=len(ns), ratio=round(sum(pk) / sb, 3) if sb else None, ci=boot(ns, pk), sumB1=round(sb, 2))
def q(vals, ps=(0.1, 0.25, 0.5, 0.75, 0.9)):
    if not vals: return None
    s = sorted(vals); return [round(s[min(len(s) - 1, int(p * len(s)))], 3) for p in ps]
def mad(v):
    if len(v) < 2: return None
    m = st.median(v); return 1.4826 * st.median([abs(x - m) for x in v])
def corr(x, y):
    if len(x) < 3: return None
    mx, my = st.mean(x), st.mean(y)
    sx = math.sqrt(sum((a - mx) ** 2 for a in x)); sy = math.sqrt(sum((b - my) ** 2 for b in y))
    if sx < 1e-9 or sy < 1e-9: return None
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / sx / sy
OK = lambda r: 95 <= r <= 105
for n in N:
    vs = [r for r in n['by'].values() if OK(r)]
    n['med'] = st.median(vs) if vs else None

# ══ 1. 두 회사 정밀 확인 ═════════════════════════════════════
def diffs(h, filt=lambda n: True):
    out = []
    for n in N:
        if h in n['by'] and OK(n['by'][h]) and filt(n):
            r = n['by'][h]
            out.append(dict(q=n['q'], reg=n['reg'], field=n['field'], vs_ours=None if n['ours'] is None else round(r - n['ours'], 4),
                            vs_sugg=None if n['sugg'] is None else round(r - n['sugg'], 4), vs_a=round(r - n['a'], 4), rate=r, day=n['day']))
    return out
def dsum(rows, key):
    v = [r[key] for r in rows if r[key] is not None]
    if not v: return dict(n=0)
    return dict(n=len(v), quant=q(v), below_005=sum(1 for d in v if -0.05 <= d < 0), below=sum(1 for d in v if d < 0), above=sum(1 for d in v if d > 0),
                within_005=sum(1 for d in v if abs(d) <= 0.05))
pair = {}
for h in PAIR + ['_merged']:
    rows = diffs(h) if h != '_merged' else diffs(PAIR[0]) + diffs(PAIR[1])
    one = dict(all={k: dsum(rows, k) for k in ('vs_ours', 'vs_sugg', 'vs_a')})
    for grp in ('q', 'reg', 'field'):
        one['by_' + grp] = {g: {k: dsum([r for r in rows if r[grp] == g], k) for k in ('vs_ours', 'vs_sugg', 'vs_a')} for g in sorted(set(r[grp] for r in rows))}
    one['rates'] = q([r['rate'] for r in rows]); one['n'] = len(rows); one['mad'] = round(mad([r['rate'] for r in rows]) or 0, 3)
    one['hist_vs_ours'] = Counter(round(math.floor(r['vs_ours'] / 0.05) * 0.05, 2) for r in rows if r['vs_ours'] is not None and abs(r['vs_ours']) < 1)
    one['hist_vs_sugg'] = Counter(round(math.floor(r['vs_sugg'] / 0.05) * 0.05, 2) for r in rows if r['vs_sugg'] is not None and abs(r['vs_sugg']) < 1)
    one['hist_vs_a'] = Counter(round(math.floor(r['vs_a'] / 0.1) * 0.1, 1) for r in rows if abs(r['vs_a']) < 3)
    pair[h] = one
both = [n for n in N if PAIR[0] in n['by'] and PAIR[1] in n['by']]
gaps = [n['by'][PAIR[0]] - n['by'][PAIR[1]] for n in both]
tgap = [abs(n['at'][PAIR[0]] - n['at'][PAIR[1]]) / 60 for n in both if n['at'].get(PAIR[0]) and n['at'].get(PAIR[1])]
pair['both'] = dict(n=len(both), gap_quant=q(gaps), gap_mad=round(mad(gaps) or 0, 3), corr=round(corr([n['by'][PAIR[0]] for n in both], [n['by'][PAIR[1]] for n in both]) or 0, 3),
                    time_gap_min_quant=q(tgap), same_10min=sum(1 for t in tgap if t <= 10),
                    gap_by_q={g: q([n['by'][PAIR[0]] - n['by'][PAIR[1]] for n in both if n['q'] == g]) for g in sorted(set(n['q'] for n in both))},
                    rows=[dict(day=n['day'], a=PAIR[0], b=PAIR[1], ra=n['by'][PAIR[0]], rb=n['by'][PAIR[1]], ours=n['ours'], sugg=n['sugg']) for n in both])
# 우리 투찰 공고 중 두 곳이 바로 아래 0.05 에 있었던 공고
pair['just_below_ours'] = [dict(day=n['day'], firm=h, d=round(n['by'][h] - n['ours'], 4)) for n in N if n['ours'] is not None for h in PAIR
                           if h in n['by'] and -0.05 <= n['by'][h] - n['ours'] < 0]
# 공고마다 우리 바로 아래(우리보다 낮은 투찰 중 가장 높은 것)는 누구였나 — 많이 차지한 업체
jb = Counter()
for n in N:
    if n['ours'] is None: continue
    below = [(r, h) for h, r in n['by'].items() if r < n['ours'] and OK(r)]
    if below:
        r, h = max(below)
        if n['ours'] - r <= 0.05: jb[h] += 1
pair['just_below_top'] = jb.most_common(15)
pair['ours_n'] = sum(1 for n in N if n['ours'] is not None)

# ══ 1-2. 아래 꼬리 무리 ═══════════════════════════════════════
def low_firm(n, include_ours):
    cands = [(r, h) for h, r in n['by'].items() if OK(r)]
    if include_ours and n['ours'] is not None: cands.append((n['ours'], '_ours'))
    return min(cands)[1] if cands else None
lowest_ex = Counter(low_firm(n, False) for n in N); lowest_in = Counter(low_firm(n, True) for n in N)
grp_of = {h: '+'.join(g) for g in LOWT for h in g}
LT = {}
for g in LOWT:
    key = '+'.join(g)
    rows = []
    for n in N:
        hs = [h for h in g if h in n['by'] and OK(n['by'][h])]
        if not hs: continue
        r = min(n['by'][h] for h in hs)
        others = [v for h, v in n['by'].items() if h not in g and OK(v)]
        is_low = (not others) or r < min(others)
        rows.append(dict(n=n, r=r, low=is_low))
    lo = [x['r'] for x in rows if x['low']]; nl = [x['r'] for x in rows if not x['low']]
    rs = [x['r'] for x in rows]
    vs_s = [x['r'] - x['n']['sugg'] for x in rows if x['n']['sugg'] is not None]
    vs_o = [x['r'] - x['n']['ours'] for x in rows if x['n']['ours'] is not None]
    vs_o_low = [x['r'] - x['n']['ours'] for x in rows if x['n']['ours'] is not None and x['low']]
    rows_s = [x for x in rows if x['n']['sugg'] is not None]; rows_o = [x for x in rows if x['n']['ours'] is not None]
    LT[key] = dict(n=len(rows), lowest=len(lo), lowest_with_ours=sum(lowest_in[h] for h in g), lowest_ex=sum(lowest_ex[h] for h in g),
                   rate_low=q(lo), rate_notlow=q(nl), rate_all=q(rs), mad=round(mad(rs) or 0, 3),
                   below_a_share=round(sum(1 for x in rows if x['r'] < x['n']['a']) / len(rows), 3) if rows else None,
                   vs_sugg=q(vs_s), vs_ours=q(vs_o), vs_ours_when_low=q(vs_o_low),
                   corr_sugg=None if len(rows_s) < 10 else round(corr([x['r'] for x in rows_s], [x['n']['sugg'] for x in rows_s]) or 0, 3), n_sugg=len(rows_s),
                   corr_ours=None if len(rows_o) < 10 else round(corr([x['r'] for x in rows_o], [x['n']['ours'] for x in rows_o]) or 0, 3), n_ours=len(rows_o),
                   by_field=Counter(x['n']['field'] for x in rows))
# 무리 안 업체끼리 상관(같이 들어간 공고)
LTcorr = {}
for g1, g2 in combinations(LOWT, 2):
    k1, k2 = '+'.join(g1), '+'.join(g2)
    xs, ys = [], []
    for n in N:
        a1 = [n['by'][h] for h in g1 if h in n['by'] and OK(n['by'][h])]; a2 = [n['by'][h] for h in g2 if h in n['by'] and OK(n['by'][h])]
        if a1 and a2: xs.append(min(a1)); ys.append(min(a2))
    LTcorr[k1 + ' ~ ' + k2] = dict(n=len(xs), corr=None if len(xs) < 10 else round(corr(xs, ys) or 0, 3), gap_mad=None if len(xs) < 5 else round(mad([a - b for a, b in zip(xs, ys)]), 3))
# 우리 공고에 무리가 몇 곳 오고, 그 업체들을 빼면 우리 P 가 얼마나 오르나
LTH = set(h for g in LOWT for h in g)
imp = []
for n in N:
    if n['ours'] is None: continue
    present = sorted(set('+'.join(g) for g in LOWT for h in g if h in n['by']))
    comp_wo = sorted(r for h, r in n['by'].items() if h not in LTH)
    nwo = len(comp_wo)
    imp.append(dict(n=n, k=len(present), p=P(n, n['ours']), p_wo=Pc(n, comp_wo, n['ours']), b=n['B1'], b_wo=1 / (nwo + 1)))
LTimpact = dict(count_dist=Counter(x['k'] for x in imp),
                by_k={k: dict(notices=len(v), sumP=round(sum(x['p'] for x in v), 3), sumP_without=round(sum(x['p_wo'] for x in v), 3),
                             sumB1=round(sum(x['b'] for x in v), 3), sumB1_without=round(sum(x['b_wo'] for x in v), 3))
                      for k, v in ((k, [x for x in imp if x['k'] == k]) for k in sorted(set(x['k'] for x in imp)))},
                total=dict(sumP=round(sum(x['p'] for x in imp), 3), sumP_without=round(sum(x['p_wo'] for x in imp), 3)))

# ══ 2. 같이 움직이는 업체 무리 ════════════════════════════════
firm_notices = defaultdict(list)
for i, n in enumerate(N):
    for h, r in n['by'].items():
        if OK(r): firm_notices[h].append(i)
MINCO = 15
firms = [h for h, v in firm_notices.items() if len(v) >= MINCO]
def pair_stats(data):
    # data[h] = {i: 값}  → 같이 들어간 공고 15건 이상 쌍의 상관 · 차이 MAD
    out = {}
    fl = [h for h in firms if h in data and len(data[h]) >= MINCO]
    for a, b in combinations(fl, 2):
        da, db = data[a], data[b]
        if len(da) > len(db): da, db = db, da
        co = [i for i in da if i in db]
        if len(co) < MINCO: continue
        x = [data[a][i] for i in co]; y = [data[b][i] for i in co]
        c = corr(x, y)
        out[(a, b)] = (len(co), c, mad([u - v for u, v in zip(x, y)]), mad(x), mad(y))
    return out
def base_data(kind):
    d = defaultdict(dict)
    for i, n in enumerate(N):
        ref = n['med'] if kind == 'med' else (n['sugg'] if kind == 'sugg' else 0.0)
        if ref is None: continue
        for h, r in n['by'].items():
            if OK(r): d[h][i] = r - ref
    return d
def permute(data, rng):
    # 업체마다 자기 값들을 자기가 들어간 공고 사이에서 섞음(업체 분포는 그대로, 공고 간 짝만 깨짐)
    out = {}
    for h, m in data.items():
        ks = list(m.keys()); vs = list(m.values()); rng.shuffle(vs); out[h] = dict(zip(ks, vs))
    return out
def components(edges, nodes):
    par = {h: h for h in nodes}
    def fd(h):
        while par[h] != h: par[h] = par[par[h]]; h = par[h]
        return h
    for a, b in edges: par[fd(a)] = fd(b)
    g = defaultdict(list)
    for h in nodes: g[fd(h)].append(h)
    return sorted([sorted(v) for v in g.values() if len(v) >= 2], key=lambda v: (-len(v), v))   # 순서 고정(같은 크기는 업체 해시 순)
CL = {}
prng = random.Random(SEED)
# 「고래 제시값을 뺀 값」끼리의 상관은 쓰지 않는다 — 모든 업체에서 같은 값(제시값)을 빼면 그 값의 흔들림만으로 서로 상관이 생긴다(시험해 보니 95곳이 한 무리).
for kind in ('raw', 'med'):
    data = base_data(kind)
    obs = pair_stats(data)
    # 문턱 = 섞은 자료에서 한 번에 평균 1쌍만 우연히 넘는 상관 값(가족 단위 오류 ≈ 1쌍)
    perm_c = []; perm_sizes = []; perm_edges = []
    for k in range(NPERM):
        ps = pair_stats(permute(data, prng))
        perm_c += [v[1] for v in ps.values() if v[1] is not None]
    perm_c.sort(reverse=True)
    T = perm_c[NPERM - 1] if len(perm_c) >= NPERM else 0.99
    T = max(T, 0.5)
    edges = [(a, b) for (a, b), v in obs.items() if v[1] is not None and v[1] >= T]
    comps = components(edges, set(h for e in edges for h in e))
    # 섞은 자료에서 같은 문턱으로 생기는 무리 크기
    for k in range(min(NPERM, 20)):
        ps = pair_stats(permute(data, prng))
        e2 = [(a, b) for (a, b), v in ps.items() if v[1] is not None and v[1] >= T]
        perm_edges.append(len(e2)); perm_sizes.append(max([len(c) for c in components(e2, set(h for e in e2 for h in e))] or [0]))
    cdist = Counter(round(math.floor(v[1] * 10) / 10, 1) for v in obs.values() if v[1] is not None)
    pdist = Counter(round(math.floor(c * 10) / 10, 1) for c in perm_c)
    CL[kind] = dict(pairs=len(obs), threshold=round(T, 3), edges=len(edges), edges_perm_mean=round(st.mean(perm_edges), 2) if perm_edges else None,
                    perm_max_cluster=perm_sizes, clusters=[sorted(c) for c in comps],
                    corr_hist_obs=dict(sorted(cdist.items())), corr_hist_perm_per_run={k: round(v / NPERM, 1) for k, v in sorted(pdist.items())},
                    edge_list=[dict(a=a, b=b, n=obs[(a, b)][0], corr=round(obs[(a, b)][1], 3), gap_mad=round(obs[(a, b)][2], 3),
                                    mad_a=round(obs[(a, b)][3], 3), mad_b=round(obs[(a, b)][4], 3)) for a, b in edges],
                    top_pairs=[dict(a=a, b=b, n=v[0], corr=round(v[1], 3), gap_mad=round(v[2], 3), mad_a=round(v[3], 3), mad_b=round(v[4], 3))
                               for (a, b), v in sorted(obs.items(), key=lambda t: -(t[1][1] or -9))[:25]])
    print(kind, 'pairs', len(obs), 'T', round(T, 3), 'edges', len(edges), 'perm edges', CL[kind]['edges_perm_mean'], 'clusters', [len(c) for c in comps])
# 고정 간격(같은 정보 + 같은 자리): 각자 퍼짐은 큰데 차이의 퍼짐은 아주 작은 쌍
raw = base_data('raw'); rawp = pair_stats(raw)
CONST = [dict(a=a, b=b, n=v[0], corr=None if v[1] is None else round(v[1], 3), gap_mad=round(v[2], 3), mad_a=round(v[3], 3), mad_b=round(v[4], 3))
         for (a, b), v in rawp.items() if v[2] is not None and v[3] >= 0.15 and v[4] >= 0.15 and v[2] <= 0.25 * min(v[3], v[4])]
# 같은 회사 추정: 같은 공고에 10분 안에 투찰한 비율
SAMECO = []; ALLS10 = []
for (a, b), v in rawp.items():
    co = [i for i in firm_notices[a] if i in raw[b]]
    t = [abs(N[i]['at'][a] - N[i]['at'][b]) for i in co if N[i]['at'].get(a) and N[i]['at'].get(b)]
    if len(t) >= MINCO:
        s10 = sum(1 for x in t if x <= 600) / len(t); ALLS10.append(s10)
        if s10 >= 0.5: SAMECO.append(dict(a=a, b=b, n=len(t), share_10min=round(s10, 3), gap_mad=round(v[2], 3), corr=None if v[1] is None else round(v[1], 3)))
SAMECO_BASE = dict(pairs=len(ALLS10), quant=q(ALLS10, (0.5, 0.9, 0.99)), over_05=sum(1 for x in ALLS10 if x >= 0.5))
# 같은 시각 무리(같은 사무실·대행 추정): 10분 안 투찰 비율 0.5 이상 쌍을 잇고, 무리 안 업체들이 한 공고에서 어떻게 서는지
OFFICE = []
for comp_ in components([(x['a'], x['b']) for x in SAMECO], set(h for x in SAMECO for h in (x['a'], x['b']))):
    mem = set(comp_); per = []; spreads = []; mingaps = []; rnd_mingaps = []; wins = 0; exp = 0.0
    for n in N:
        rs = sorted(n['by'][h] for h in mem if h in n['by'] and OK(n['by'][h]))
        k = len(rs)
        if not k: continue
        per.append(k)
        exp += k / (n['ncomp'] + (1 if n['ours'] is not None else 0))
        valid = [(r, h) for h, r in n['by'].items() if r >= n['a']] + ([(n['ours'], '_ours')] if n['ours'] is not None and n['ours'] >= n['a'] else [])
        if valid and min(valid)[1] in mem: wins += 1
        if k >= 2:
            spreads.append(rs[-1] - rs[0]); mingaps.append(min(b_ - a_ for a_, b_ in zip(rs, rs[1:])))
            # 같은 공고의 다른 업체를 같은 수만큼 아무렇게나 뽑았을 때의 최소 간격
            others = [r for h, r in n['by'].items() if h not in mem and OK(r)]
            if len(others) >= k:
                for _ in range(20):
                    sm = sorted(prng.sample(others, k)); rnd_mingaps.append(min(b_ - a_ for a_, b_ in zip(sm, sm[1:])))
    OFFICE.append(dict(members=sorted(mem), notices=len(per), per_notice=Counter(per), spread=q(spreads), min_gap=q(mingaps), min_gap_random=q(rnd_mingaps),
                       wins=wins, expected=round(exp, 2), win_ratio=round(wins / exp, 3) if exp else None))
# 무리별 특징
def cluster_profile(members):
    mem = set(members)
    pos_s = [n['by'][h] - n['sugg'] for n in N if n['sugg'] for h in mem if h in n['by'] and OK(n['by'][h])]
    pos_m = [n['by'][h] - n['med'] for n in N if n['med'] for h in mem if h in n['by'] and OK(n['by'][h])]
    per = [sum(1 for h in mem if h in n['by']) for n in N]
    wins = 0; exp = 0.0
    for n in N:
        k = sum(1 for h in mem if h in n['by'])
        if not k: continue
        exp += k / (n['ncomp'] + (1 if n['ours'] is not None else 0))
        valid = [(r, h) for h, r in n['by'].items() if r >= n['a']] + ([(n['ours'], '_ours')] if n['ours'] is not None and n['ours'] >= n['a'] else [])
        if valid and min(valid)[1] in mem: wins += 1
    return dict(firms=len(mem), pos_vs_sugg=q(pos_s), pos_vs_med=q(pos_m), n_bids=len(pos_m),
                per_notice=Counter(per), notices_with_any=sum(1 for k in per if k), wins=wins, expected=round(exp, 2), win_ratio=round(wins / exp, 3) if exp else None,
                fields=Counter(n['field'] for n in N for h in mem if h in n['by']))
for kind in CL:
    CL[kind]['profiles'] = [cluster_profile(c) for c in CL[kind]['clusters']]
# 고래 이용사 후보: 제시값과 같이 움직이는 업체(제시값 있는 공고 15건 이상)
GU = []
for h in firm_notices:
    xs = [(n['by'][h], n['sugg']) for n in N if n['sugg'] and h in n['by'] and OK(n['by'][h])]
    if len(xs) < MINCO: continue
    c = corr([a for a, b in xs], [b for a, b in xs]); d = [a - b for a, b in xs]
    GU.append(dict(h=h, n=len(xs), corr=None if c is None else round(c, 3), diff_quant=q(d), diff_mad=round(mad(d), 3), within_005=sum(1 for x in d if abs(x) <= 0.05)))
# 섞은 시험: 제시값과의 상관 문턱
gperm = []
for k in range(200):
    for g in GU:
        xs = [(n['by'][g['h']], n['sugg']) for n in N if n['sugg'] and g['h'] in n['by'] and OK(n['by'][g['h']])]
        a = [x[0] for x in xs]; b = [x[1] for x in xs]; prng.shuffle(b)
        c = corr(a, b)
        if c is not None: gperm.append(c)
gperm.sort(reverse=True)
GU_T = gperm[200 - 1] if len(gperm) >= 200 else 0.6     # 섞은 자료에서 한 번에 평균 1곳만 넘는 값
for g in GU: g['user'] = g['corr'] is not None and g['corr'] >= GU_T
# 제시값 바로 곁(±0.05 · ±0.02)에 서는 비율 — 제시값을 그 업체가 들어간 공고 사이에서 섞어 우연한 비율과 비교(200번)
for g in GU:
    xs = [(N[i]['by'][g['h']], N[i]['sugg']) for i in firm_notices[g['h']] if N[i]['sugg']]
    a = [x[0] for x in xs]; b = [x[1] for x in xs]
    obs5 = sum(1 for u, v in zip(a, b) if abs(u - v) <= 0.05); obs2 = sum(1 for u, v in zip(a, b) if abs(u - v) <= 0.02)
    ge = 0; null = []
    for k in range(200):
        bb = b[:]; prng.shuffle(bb); c5 = sum(1 for u, v in zip(a, bb) if abs(u - v) <= 0.05); null.append(c5)
        if c5 >= obs5: ge += 1
    g.update(near005=obs5, near002=obs2, near005_null_mean=round(st.mean(null), 2), near_p=round((ge + 1) / 201, 4))
    g['near_user'] = g['near_p'] <= 0.01 and obs5 >= 5
GU.sort(key=lambda g: -(g['corr'] or -9))
USERS = [g['h'] for g in GU if g['user'] or g['near_user']]
print('고래 이용사 후보', len(USERS), '/', len(GU), '문턱', round(GU_T, 3))

# ══ 3. 전략 ══════════════════════════════════════════════════
def evaluate(ns_all, choose, cut):
    tr = [n for n in ns_all if period(n, cut) == 'train']; te = [n for n in ns_all if period(n, cut) == 'test']
    return dict(train=summ(tr, choose), test=summ(te, choose))
DELTAS = [round(-0.30 + 0.005 * k, 3) for k in range(121)]          # −0.30 ~ +0.30
def sugg_strategy(cut):
    ns = [n for n in N if n['sugg']]
    tr = [n for n in ns if period(n, cut) == 'train']; te = [n for n in ns if period(n, cut) == 'test']
    curve = {}
    for d in DELTAS:
        pt = sum(P(n, n['sugg'] + d) for n in tr) / sum(n['B1'] for n in tr)
        pe = sum(P(n, n['sugg'] + d) for n in te) / sum(n['B1'] for n in te) if te else None
        curve[d] = (round(pt, 3), None if pe is None else round(pe, 3))
    narrow = [d for d in DELTAS if -0.05 <= d <= 0.05]
    best = max(narrow, key=lambda d: curve[d][0]); bestw = max(DELTAS, key=lambda d: curve[d][0])
    # 고래 이용사 무리의 제시값 대비 위치(앞 기간) — 그 바로 아래·위
    pos = [n['by'][h] - n['sugg'] for n in tr for h in USERS if h in n['by'] and OK(n['by'][h])]
    mu = st.median(pos) if pos else 0.0
    res = dict(n_train=len(tr), n_test=len(te), curve=curve, best_narrow=best, best_wide=bestw,
               sugg=dict(train=summ(tr, lambda n: P(n, n['sugg'])), test=summ(te, lambda n: P(n, n['sugg']))),
               best_narrow_eval=dict(train=summ(tr, lambda n: P(n, n['sugg'] + best)), test=summ(te, lambda n: P(n, n['sugg'] + best))),
               best_wide_eval=dict(train=summ(tr, lambda n: P(n, n['sugg'] + bestw)), test=summ(te, lambda n: P(n, n['sugg'] + bestw))),
               users_pos_train=q(pos), users_median=round(mu, 4),
               random=dict(train=summ(tr, lambda n: sum(P(n, 99 + k * 0.01) for k in range(201)) / 201), test=summ(te, lambda n: sum(P(n, 99 + k * 0.01) for k in range(201)) / 201)),
               fixed_9905=dict(train=summ(tr, lambda n: P(n, 99.05)), test=summ(te, lambda n: P(n, 99.05))))
    # 이용사 무리를 피함: 그 공고에 실제로 온 이용사의 「앞 기간 제시값 대비 위치」로 예상 → 예상 위치들 사이 가장 넓은 빈칸의 위 끝 바로 아래
    upos = {}
    for h in USERS:
        v = [n['by'][h] - n['sugg'] for n in tr if h in n['by'] and OK(n['by'][h])]
        if len(v) >= 3: upos[h] = st.median(v)
    def avoid(n, presence):
        pred = sorted(n['sugg'] + upos[h] for h in upos if presence(n, h))
        grid = [n['sugg'] + d for d in DELTAS if -0.1 <= d <= 0.1]
        if not pred: return n['sugg']
        def score(x):
            i = bisect.bisect_left(pred, x); below = pred[i - 1] if i > 0 else -9
            return F(n, x) - F(n, below)
        return max(grid, key=score)
    part = {h: sum(1 for n in tr if h in n['by']) / len(tr) for h in upos} if tr else {}
    res['avoid_present'] = dict(train=summ(tr, lambda n: P(n, avoid(n, lambda n, h: h in n['by']))), test=summ(te, lambda n: P(n, avoid(n, lambda n, h: h in n['by']))))
    res['avoid_likely'] = dict(train=summ(tr, lambda n: P(n, avoid(n, lambda n, h: part.get(h, 0) >= 0.3))), test=summ(te, lambda n: P(n, avoid(n, lambda n, h: part.get(h, 0) >= 0.3))))
    res['n_user_pos'] = len(upos)
    return res
def nosugg_strategy(cut, clusters):
    # 고래 없이: 앞 기간 참여율로 그 공고에 올 만한 무리 업체(같은 분야 참여율 ≥ 0.3)의 앞 기간 중앙값을 예상 위치로 → 98.8~99.4 에서 예상 위치 바로 아래 빈칸이 가장 넓은 x
    tr = [n for n in N if period(n, cut) == 'train']; te = [n for n in N if period(n, cut) == 'test']
    mem = set(h for c in clusters for h in c)
    medpos = {}; partf = defaultdict(dict)
    for h in mem:
        v = [n['by'][h] for n in tr if h in n['by'] and OK(n['by'][h])]
        if len(v) >= 5: medpos[h] = st.median(v)
    for fld in set(n['field'] for n in tr):
        nf = [n for n in tr if n['field'] == fld]
        for h in medpos: partf[fld][h] = sum(1 for n in nf if h in n['by']) / len(nf)
    grid = [round(98.8 + 0.005 * k, 3) for k in range(121)]
    def choose(n, present):
        pred = sorted(medpos[h] for h in medpos if present(n, h))
        def score(x):
            i = bisect.bisect_left(pred, x); below = pred[i - 1] if i > 0 else -9
            return F(n, x) - F(n, below)
        return max(grid, key=score) if pred else 99.05
    return dict(n_members=len(medpos), n_train=len(tr), n_test=len(te),
                fixed_9905=evaluate(N, lambda n: P(n, 99.05), cut),
                random=evaluate(N, lambda n: sum(P(n, 99 + k * 0.01) for k in range(201)) / 201, cut),
                avoid_likely=evaluate(N, lambda n: P(n, choose(n, lambda n, h: partf.get(n['field'], {}).get(h, 0) >= 0.3)), cut),
                avoid_present=evaluate(N, lambda n: P(n, choose(n, lambda n, h: h in n['by'])), cut))
def lowtail_strategy(cut):
    # (가) 고래 제시값 (나) 무리 예상 위치 중 가장 낮은 곳 − δ (다) 가장 높은 곳 + δ — 예상 위치 = 앞 기간 제시값 대비 중앙값(제시값 있는 공고) / 앞 기간 중앙값(없는 공고)
    tr = [n for n in N if period(n, cut) == 'train']; te = [n for n in N if period(n, cut) == 'test']
    offs, meds, part = {}, {}, {}
    for g in LOWT:
        k = '+'.join(g)
        v = [min(n['by'][h] for h in g if h in n['by']) for n in tr if any(h in n['by'] for h in g)]
        vs = [min(n['by'][h] for h in g if h in n['by']) - n['sugg'] for n in tr if n['sugg'] and any(h in n['by'] for h in g)]
        if v: meds[k] = st.median(v); part[k] = len(v) / len(tr)
        if len(vs) >= 3: offs[k] = st.median(vs)
    def pred(n, present):
        out = []
        for g in LOWT:
            k = '+'.join(g)
            if not present(n, g, k): continue
            if n['sugg'] is not None and k in offs: out.append(n['sugg'] + offs[k])
            elif k in meds: out.append(meds[k])
        return out
    PRES = dict(present=lambda n, g, k: any(h in n['by'] for h in g), likely=lambda n, g, k: part.get(k, 0) >= 0.3)
    res = dict(offs={k: round(v, 3) for k, v in offs.items()}, meds={k: round(v, 3) for k, v in meds.items()}, part={k: round(v, 3) for k, v in part.items()})
    ns_s = [n for n in N if n['sugg']]
    res['ga_sugg'] = evaluate(ns_s, lambda n: P(n, n['sugg']), cut)
    for nm, pres in PRES.items():
        for side in ('below', 'above'):
            cur = {}
            for d in (0.005, 0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3):
                def ch(n, d=d):
                    p = pred(n, pres)
                    if not p: return n['sugg'] if n['sugg'] else 99.05
                    return (min(p) - d) if side == 'below' else (max(p) + d)
                cur[d] = evaluate(N, lambda n, ch=ch: P(n, ch(n)), cut)
            bd = max(cur, key=lambda d: cur[d]['train']['ratio'] or 0)
            res[f'{side}_{nm}'] = dict(by_delta={str(d): [v['train']['ratio'], v['test']['ratio']] for d, v in cur.items()}, best=bd, best_eval=cur[bd])
            # 제시값 있는 공고만 따로(가 와 같은 공고)
            curs = {d: evaluate(ns_s, lambda n, d=d: P(n, (min(pred(n, pres) or [n['sugg']]) - d) if side == 'below' else (max(pred(n, pres) or [n['sugg']]) + d)), cut) for d in (0.01, 0.05)}
            res[f'{side}_{nm}_sugg_notices'] = {str(d): [v['train']['ratio'], v['test']['ratio'], v['test']['ci']] for d, v in curs.items()}
    return res
STRAT = {}
for nm, cut in (('main', CUT), ('aux', CUT2)):
    STRAT[nm] = dict(sugg=sugg_strategy(cut), nosugg=nosugg_strategy(cut, CL['med']['clusters'] + CL['raw']['clusters']), lowtail=lowtail_strategy(cut))
    s = STRAT[nm]['sugg']
    print(nm, 'sugg', s['sugg']['test'], 'best δ', s['best_narrow'], s['best_narrow_eval']['test'], 'wide', s['best_wide'], s['best_wide_eval']['test'],
          'avoid_present', s['avoid_present']['test'], 'likely', s['avoid_likely']['test'])
    ns = STRAT[nm]['nosugg']; print('  nosugg 99.05', ns['fixed_9905']['test'], 'avoid_likely', ns['avoid_likely']['test'], 'avoid_present', ns['avoid_present']['test'])
    lt = STRAT[nm]['lowtail']
    for k in ('below_present', 'below_likely', 'above_present', 'above_likely'):
        print('  ', k, lt[k]['best'], lt[k]['best_eval']['test'], lt[k + '_sugg_notices'])
    print('   ga', lt['ga_sugg']['test'])


# ══ price-r4 추가 ═════════════════════════════════════════════
def half(n): return n['day'][:4] + ('H1' if int(n['day'][5:7]) <= 6 else 'H2')
HALVES = sorted(set(half(n) for n in N))
R4 = {}
# ① 두 회사 반기별: 우리 바로 아래(−0.05~0) · 그 공고 맨 아래(우리 뺌 / 우리 포함) · 우리 대비 차이 중앙값
pf = {}
for h in PAIR + ['_both']:
    hs = PAIR if h == '_both' else [h]
    rows = {}
    for hv in HALVES:
        ns = [n for n in N if half(n) == hv]
        bids = [(n, n['by'][x]) for n in ns for x in hs if x in n['by'] and OK(n['by'][x])]
        withours = [(n, r) for n, r in bids if n['ours'] is not None]
        jb = sum(1 for n, r in withours if -0.05 <= r - n['ours'] < 0)
        low_ex = sum(1 for n in ns if low_firm(n, False) in hs); low_in = sum(1 for n in ns if low_firm(n, True) in hs)
        rows[hv] = dict(notices=len(ns), bids=len(bids), with_ours=len(withours), just_below=jb, lowest_ex_ours=low_ex, lowest_with_ours=low_in,
                        below_ours=sum(1 for n, r in withours if r < n['ours']),
                        diff_ours_median=round(st.median([r - n['ours'] for n, r in withours]), 3) if withours else None,
                        diff_sugg_median=round(st.median([r - n['sugg'] for n, r in bids if n['sugg']]), 3) if any(n['sugg'] for n, r in bids) else None,
                        rate_median=round(st.median([r for n, r in bids]), 3) if bids else None)
    pf[h] = rows
R4['pair_by_half'] = pf
R4['ours_by_half'] = {hv: dict(notices=sum(1 for n in N if half(n) == hv), ours=sum(1 for n in N if half(n) == hv and n['ours'] is not None),
                               ours_median=round(st.median([n['ours'] for n in N if half(n) == hv and n['ours'] is not None]), 3) if any(half(n) == hv and n['ours'] is not None for n in N) else None,
                               sugg=sum(1 for n in N if half(n) == hv and n['sugg'])) for hv in HALVES}
# ② 맨 아래 투찰 상위 10곳(우리 뺌) — 전체 · 반기별 순위
top_all = [h for h, c in lowest_ex.most_common(11) if h][:10]
rank = {}
for hv in HALVES:
    cnt = Counter(low_firm(n, False) for n in N if half(n) == hv)
    order = [h for h, c in cnt.most_common()]
    rank[hv] = {h: dict(count=cnt.get(h, 0), rank=(order.index(h) + 1) if h in order else None) for h in top_all}
    rank[hv]['_top3'] = [[h, c] for h, c in cnt.most_common(3)]
R4['lowest_top10'] = dict(all=[[h, lowest_ex[h]] for h in top_all], by_half=rank)
# ③ 아래 꼬리 업체 「자기 자리」 반기별(그 공고 맨 아래일 때 사정률 중앙값)
home = {}
for g in LOWT + [[h] for h in top_all if h not in grp_of]:
    k = '+'.join(g); d = {}
    for hv in HALVES:
        v = []
        for n in N:
            if half(n) != hv: continue
            hs = [h for h in g if h in n['by'] and OK(n['by'][h])]
            if not hs: continue
            r = min(n['by'][h] for h in hs)
            others = [x for hh, x in n['by'].items() if hh not in g and OK(x)]
            if not others or r < min(others): v.append(r)
        d[hv] = [round(st.median(v), 3), len(v)] if v else None
    home[k] = d
R4['home_by_half'] = home
# ④ 무리를 뺐을 때 우리 확률 증가 — 반기별
imp_h = {}
for hv in HALVES:
    v = [x for x in imp if half(x['n']) == hv]
    if v: imp_h[hv] = dict(notices=len(v), sumP=round(sum(x['p'] for x in v), 3), sumP_without=round(sum(x['p_wo'] for x in v), 3),
                          sumB1=round(sum(x['b'] for x in v), 3), sumB1_without=round(sum(x['b_wo'] for x in v), 3))
R4['impact_by_half'] = imp_h
R4['impact_total'] = dict(sumP=round(sum(x['p'] for x in imp), 3), sumP_without=round(sum(x['p_wo'] for x in imp), 3),
                          sumB1=round(sum(x['b'] for x in imp), 3), sumB1_without=round(sum(x['b_wo'] for x in imp), 3), notices=len(imp))
# ⑤ 「99.05 는 아래 꼬리 무리 바로 위라서 통한다」 직접 확인
#    (a) 99.05 바로 아래 경쟁자(c↓)가 아래 꼬리 업체인 공고 vs 아닌 공고의 99.05 배율
#    (b) 아래 꼬리 업체를 모두 뺐을 때 99.05 배율(1/N 도 같이 다시 셈)
#    (c) 99.05 바로 아래 0.6 안(98.45~99.05)에 아래 꼬리 업체가 있는 공고 vs 없는 공고
def cdown(n, x):
    c = [(r, h) for h, r in n['by'].items() if r < x]
    return max(c)[1] if c else None
ga = [n for n in N if cdown(n, 99.05) in LTH]; gb = [n for n in N if cdown(n, 99.05) not in LTH]
gc = [n for n in N if any(h in LTH and 98.45 <= r < 99.05 for h, r in n['by'].items())]; gd = [n for n in N if n not in gc]
def ratio_wo(ns, x):
    sp = 0; sb = 0
    for n in ns:
        comp = sorted(r for h, r in n['by'].items() if h not in LTH); sp += Pc(n, comp, x); sb += 1 / (len(comp) + 1)
    return round(sp / sb, 3) if sb else None
R4['x9905_explain'] = dict(cdown_is_lowtail=summ(ga, lambda n: P(n, 99.05)), cdown_not_lowtail=summ(gb, lambda n: P(n, 99.05)),
                           lowtail_within_06_below=summ(gc, lambda n: P(n, 99.05)), no_lowtail_within_06=summ(gd, lambda n: P(n, 99.05)),
                           all=summ(N, lambda n: P(n, 99.05)), all_without_lowtail=ratio_wo(N, 99.05),
                           random_all=summ(N, lambda n: sum(P(n, 99 + k * 0.01) for k in range(201)) / 201),
                           curve_all={str(x): round(sum(P(n, x) for n in N) / sum(n['B1'] for n in N), 3) for x in [round(98.5 + 0.05 * k, 2) for k in range(21)]},
                           curve_without_lowtail={str(x): ratio_wo(N, x) for x in [round(98.5 + 0.05 * k, 2) for k in range(21)]})
# ⑥ 무리 바로 위(예상 자리 + δ) vs 99.05 — 같은 공고 짝 비교(뒤 기간)
for nm in STRAT:
    lt = STRAT[nm]['lowtail']
    R4.setdefault('above_vs_9905', {})[nm] = {k: lt[k]['by_delta'] for k in ('above_present', 'above_likely')}
    R4['above_vs_9905'][nm]['x9905'] = STRAT[nm]['nosugg']['fixed_9905']

out = dict(r4=R4, meta=dict(n=len(N), cut=CUT, cut2=CUT2, nperm=NPERM, days=[N[0]['day'], N[-1]['day']], fields=Counter(n['field'] for n in N),
                     with_sugg=sum(1 for n in N if n['sugg']), ours=sum(1 for n in N if n['ours'] is not None), reg=Counter(n['reg'] for n in N)),
           pair={k: v for k, v in pair.items()}, lowtail=dict(groups=LT, corr=LTcorr, impact=LTimpact,
           lowest_ex_top=lowest_ex.most_common(12), lowest_in_top=lowest_in.most_common(12)),
           clusters=CL, const_gap=CONST, same_co_time=SAMECO, same_co_base=SAMECO_BASE, office=OFFICE, golae_users=dict(threshold=round(GU_T, 3), firms=GU), strategy=STRAT)
json.dump(out, open(os.path.join(outdir, 'r3_raw.json'), 'w', encoding='utf-8'), ensure_ascii=False, default=lambda o: dict(o) if isinstance(o, Counter) else str(o))
print('ok')
