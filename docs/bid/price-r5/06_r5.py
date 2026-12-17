# 입찰관리 price-r5 — 계열사 그룹의 「그물」 배치 분석(읽기만 한 자료로, DB 변경 없음)
#
# 입력: price-r3/05_export.sql 결과(앞 'N|' 뗀 것 — 저장소 밖) + 그룹 파일(저장소 밖, {"groups": {"K1": [해시, …], …}})
#       해시 = md5(사업자번호) 앞 8자리 — 그룹 표 bid_res_firm_groups 의 사업자번호로 만든다(실명 · 사업자번호는 저장소에 두지 않음)
# 실행: python 06_r5.py <notices.txt> <groups.json> <출력 폴더> [--cuts 2026-06-14,2025-12-15,2025-06-15]
# 출력: r5.json(그룹 코드 K · 업체는 그룹 안 순번 K2a … 로만, 해시 없음) — 저장소 results/ 에 그대로 둘 수 있음
#
# 낙찰 확률 방법은 price-r2 · r4 와 같다: P(x) = P(c↓ < a ≤ x) ÷ (1 + 같은 값 수), a = 예가 범위 15개 중 4개 평균.
#   배율 = Σ P ÷ Σ 1/(경쟁 수). 전략 값은 앞 기간에서만 정하고 뒤 기간에서 잰다.
import sys, json, math, random, bisect, statistics as st, os
from collections import defaultdict, Counter

args = sys.argv[1:]
src, gfile, outdir = args[0], args[1], args[2]
def opt(name, dflt):
    return args[args.index(name) + 1] if name in args else dflt
CUTS = opt('--cuts', '2026-06-14,2025-12-15,2025-06-15').split(',')
SEED = 20261217
os.makedirs(outdir, exist_ok=True)
G = json.load(open(gfile, encoding='utf-8'))['groups']
GOF = {h: k for k, hs in G.items() for h in hs}
MCODE = {h: k + 'abcdefgh'[i] for k, hs in G.items() for i, h in enumerate(hs)}   # 그룹 안 업체 코드(K2a …)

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
    N.append(dict(no=f[0], field=f[1], day=f[3], half=f[3][:4] + (' H1' if int(f[3][5:7]) <= 6 else ' H2'), a=float(f[4]), rng=rng,
                  sugg=float(f[9]) if f[9] else None, comp=comp, ours=ours[0] if ours else None, ncomp=len(comp),
                  by={h: r for h, r, o, t in bids if not o}, at={h: t for h, r, o, t in bids if not o}))
FN = [n for n in N if n['field'] != 'other']     # 분야 안
print('공고', len(N), '분야 안', len(FN))

rnd = random.Random(SEED)
SIM = {}
def SEGMENTS(r):
    if r >= 3: return [(-r + r / 8 * k, -r + r / 8 * (k + 1)) for k in range(8)] + [(r / 7 * k, r / 7 * (k + 1)) for k in range(7)]
    return [(-r + 2 * r / 15 * k, -r + 2 * r / 15 * (k + 1)) for k in range(15)]
for r in sorted(set(n['rng'] for n in N)):
    xs = []; segs = SEGMENTS(r)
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
for n in N:
    n['B1'] = 1.0 / (n['ncomp'] + 1)
    n['all'] = sorted(n['comp'] + ([n['ours']] if n['ours'] is not None else []))   # 그 공고 모든 투찰(우리 포함)
OK = lambda r: 95 <= r <= 105
def q(vals, ps=(0.1, 0.25, 0.5, 0.75, 0.9)):
    if not vals: return None
    s = sorted(vals); return [round(s[min(len(s) - 1, int(p * len(s)))], 3) for p in ps]
def med(v): return round(st.median(v), 3) if v else None
def mad(v):
    if len(v) < 2: return None
    m = st.median(v); return round(1.4826 * st.median([abs(x - m) for x in v]), 3)
def corr(x, y):
    if len(x) < 3: return None
    mx, my = st.mean(x), st.mean(y)
    sx = math.sqrt(sum((a - mx) ** 2 for a in x)); sy = math.sqrt(sum((b - my) ** 2 for b in y))
    if sx < 1e-9 or sy < 1e-9: return None
    return round(sum((a - mx) * (b - my) for a, b in zip(x, y)) / sx / sy, 3)
def boot_ratio(num, den, reps=2000, seed=SEED):
    m = len(num)
    if m < 2: return [None, None]
    r = random.Random(seed); vals = []
    for _ in range(reps):
        idx = [r.randrange(m) for _ in range(m)]
        d = sum(den[i] for i in idx); vals.append(sum(num[i] for i in idx) / d if d else 0)
    vals.sort(); return [round(vals[int(reps * 0.025)], 3), round(vals[int(reps * 0.975) - 1], 3)]
def remove_one(lst, v):
    out = list(lst); out.remove(v); return out
def cards(n, k):   # 그룹 k 가 그 공고에 낸 (사정률, 해시) — 유효 범위만
    return sorted((n['by'][h], h) for h in G[k] if h in n['by'] and OK(n['by'][h]))

# ══ 1. 그룹별 그물 모양 ══════════════════════════════════════
def card_P(n, r):    # 업체 한 장의 낙찰 확률(다른 모든 투찰 — 우리 · 계열사 포함 — 을 경쟁으로)
    return Pc(n, remove_one(n['all'], r), r)
def winner(n):
    v = [(r, h) for h, r in n['by'].items() if r >= n['a']] + ([(n['ours'], '_ours')] if n['ours'] is not None and n['ours'] >= n['a'] else [])
    return min(v)[1] if v else None
G1 = {}
for k in G:
    rowsP = []; rowsB = []; gP = []; gB = []; wins = 0; exp = 0.0; kn = Counter()
    net = []; roles = defaultdict(Counter); roles_n = Counter(); fields = Counter(); fields2 = Counter()
    pos = defaultdict(list); offs = defaultdict(list); cover = 0; inner_gap = []; adj = []; span = []; low = []; high = []
    tpair = defaultdict(list); vpair = defaultdict(list)
    for n in FN:
        cs = cards(n, k)
        if not cs: continue
        kn[len(cs)] += 1; fields[n['field']] += 1
        nall = len(n['all'])
        ps = [card_P(n, r) for r, h in cs]
        for p_ in ps: rowsP.append(p_); rowsB.append(1 / nall)
        gP.append(sum(ps)); gB.append(len(cs) / nall)
        w = winner(n)
        if w in G[k]: wins += 1
        exp += len(cs) / nall
        m_ = med([r for r in n['all'] if OK(r)])
        for r, h in cs:
            pos[h].append(r); offs[h].append(r - m_)
        if len(cs) >= 2:
            fields2[n['field']] += 1
            rs = [r for r, h in cs]
            g = [b - a for a, b in zip(rs, rs[1:])]
            adj += g; span.append(rs[-1] - rs[0]); inner_gap.append(max(g)); low.append(rs[0]); high.append(rs[-1])
            if rs[0] <= n['a'] <= rs[-1]: cover += 1
            net.append(dict(day=n['day'], field=n['field'], rates=[round(r, 3) for r in rs], members=[MCODE[h] for r, h in cs], a=n['a']))
            roles_n[n['half']] += 1
            roles[n['half']][MCODE[cs[0][1]] + ' 아래'] += 1; roles[n['half']][MCODE[cs[-1][1]] + ' 위'] += 1
            for i in range(len(cs)):
                for j in range(i + 1, len(cs)):
                    a_, b_ = sorted((cs[i][1], cs[j][1]))
                    vpair[(a_, b_)].append((n['by'][a_], n['by'][b_]))
                    if n['at'].get(a_) and n['at'].get(b_): tpair[(a_, b_)].append(abs(n['at'][a_] - n['at'][b_]))
    nz = sum(kn.values())
    pairs = []
    for (a_, b_), v in vpair.items():
        xa = [x for x, y in v]; xb = [y for x, y in v]
        t = tpair.get((a_, b_), [])
        pairs.append(dict(a=MCODE[a_], b=MCODE[b_], n=len(v), corr=corr(xa, xb), gap_med=med([y - x for x, y in v]), gap_mad=mad([y - x for x, y in v]),
                          mad_a=mad(xa), mad_b=mad(xb), a_below=sum(1 for x, y in v if x < y), same_10min=round(sum(1 for s in t if s <= 600) / len(t), 3) if t else None,
                          time_gap_min_med=round(st.median(t) / 60, 1) if t else None))
    G1[k] = dict(
        firms=len(G[k]), notices=nz, notices_2plus=sum(c for m, c in kn.items() if m >= 2), per_notice=dict(sorted(kn.items())),
        cards_per_notice=round(sum(m * c for m, c in kn.items()) / nz, 2) if nz else None,
        per_card=dict(n=len(rowsP), ratio=round(sum(rowsP) / sum(rowsB), 3) if rowsB else None, ci=boot_ratio(rowsP, rowsB)),
        per_group=dict(ratio=round(sum(gP) / sum(gB), 3) if gB else None, ci=boot_ratio(gP, gB), sumP=round(sum(gP), 2), wins=wins, expected=round(exp, 2),
                       win_ratio=round(wins / exp, 3) if exp else None),
        fields=dict(fields.most_common()), fields_2plus=dict(fields2.most_common()),
        members={MCODE[h]: dict(n=len(pos[h]), rate_q=q(pos[h]), rate_mad=mad(pos[h]), off_med=med(offs[h]), off_mad=mad(offs[h])) for h in G[k]},
        net=dict(n=len(span), adj_gap=q(adj), span=q(span), largest_inner_gap=q(inner_gap), low=q(low), high=q(high), a_covered=cover,
                 a_covered_share=round(cover / len(span), 3) if span else None),
        roles={hh: dict(n=roles_n[hh], top=roles[hh].most_common(6)) for hh in sorted(roles_n)},
        pairs=sorted(pairs, key=lambda x: -x['n']),
        net_sample=net[-12:])
    print(k, nz, G1[k]['cards_per_notice'], G1[k]['per_card'], G1[k]['per_group']['ratio'])

# 그룹 안 공고마다 같이 옮겨 가는가: 그룹 평균 자리(공고마다)와 개별 업체 자리의 관계 = 「공고 효과」 몫
#   업체 자리 = 업체 고정 자리 + 공고마다 그룹이 같이 움직이는 몫 + 나머지. 같이 움직이는 몫이 크면 「옮겨 감」, 작으면 「고정 자리」
def variance_split(k):
    rows = []
    for n in FN:
        cs = cards(n, k)
        if len(cs) >= 2: rows.append({h: r for r, h in cs})
    if len(rows) < 10: return None
    fixed = {h: st.median([r[h] for r in rows if h in r]) for h in G[k] if sum(1 for r in rows if h in r) >= 3}
    tot = []; shift = []; resid = []
    for r in rows:
        dev = [r[h] - fixed[h] for h in r if h in fixed]
        if len(dev) < 2: continue
        m_ = st.mean(dev)
        for d in dev: tot.append(d); shift.append(m_); resid.append(d - m_)
    v = lambda x: st.pvariance(x) if len(x) > 1 else 0
    vt = v(tot)
    return dict(n_notices=len(rows), sd_total=round(math.sqrt(vt), 3), sd_shared=round(math.sqrt(v(shift)), 3), sd_own=round(math.sqrt(v(resid)), 3),
                shared_share=round(v(shift) / vt, 3) if vt else None, fixed_pos={MCODE[h]: round(x, 3) for h, x in fixed.items()})
for k in G: G1[k]['move_split'] = variance_split(k)

# 같은 시각 투찰(10분 안 비율) — 그룹 안 쌍은 위 pairs.same_10min. price-r4 같은 시각 무리와의 겹침은 07(저장소 밖 실명)에서

# ══ 2. 경쟁 수 다시 세기 ═════════════════════════════════════
def indep(n, with_ours=True):
    seen = set(); c = 0
    for h in n['by']:
        k = GOF.get(h)
        if k is None: c += 1
        elif k not in seen: seen.add(k); c += 1
    return c + (1 if with_ours else 0)
C2 = {}
for name, sel in (('분야 안', FN), ('우리 투찰', [n for n in FN if n['ours'] is not None])):
    nf = [n['ncomp'] + 1 for n in sel]; ng = [indep(n) for n in sel]
    C2[name] = dict(n=len(sel), firms_q=q(nf), indep_q=q(ng), mean_firms=round(st.mean(nf), 2), mean_indep=round(st.mean(ng), 2),
                    sum_inv_firms=round(sum(1 / x for x in nf), 2), sum_inv_indep=round(sum(1 / x for x in ng), 2),
                    inv_change=round(sum(1 / x for x in ng) / sum(1 / x for x in nf) - 1, 3),
                    removed_q=q([a - b for a, b in zip(nf, ng)]), removed_mean=round(st.mean([a - b for a, b in zip(nf, ng)]), 2))
    C2[name]['by_half'] = {hh: dict(n=sum(1 for n in sel if n['half'] == hh),
                                   mean_firms=round(st.mean([n['ncomp'] + 1 for n in sel if n['half'] == hh]), 1),
                                   mean_indep=round(st.mean([indep(n) for n in sel if n['half'] == hh]), 1))
                          for hh in sorted(set(n['half'] for n in sel))}
print('경쟁 수', C2)

# ══ 3. 그룹 배치를 이용하는 전략 ═════════════════════════════
LO_W, HI_W = 98.3, 101.7          # 그물 빈칸을 찾는 범위(사정률)
D_GAP = [0.005, 0.01, 0.02, 0.05]
D_LOW = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3]
def learn(train):
    # 업체 예상 자리 = 앞 기간 분야별 중앙값(분야 5장 미만이면 전체), 그룹 참여율 = 분야별, 업체 참여율 = 그룹이 온 공고 중
    posf = defaultdict(list); posa = defaultdict(list); gin = Counter(); fn = Counter(); min_ = Counter()
    for n in train:
        fn[n['field']] += 1
        for k in G:
            cs = cards(n, k)
            if cs:
                gin[(k, n['field'])] += 1
                for r, h in cs: posf[(h, n['field'])].append(r); posa[h].append(r); min_[(h, n['field'])] += 1
    M = dict(pos={}, grate={}, mrate={})
    for k in G:
        for fld in fn:
            M['grate'][(k, fld)] = gin[(k, fld)] / fn[fld]
            for h in G[k]:
                v = posf[(h, fld)] if len(posf[(h, fld)]) >= 5 else posa[h]
                if v: M['pos'][(h, fld)] = st.median(v)
                M['mrate'][(h, fld)] = min_[(h, fld)] / gin[(k, fld)] if gin[(k, fld)] else 0
    return M
def predicted_net(M, n, mode):
    fld = n['field']; out = []
    for k in G:
        if mode == 'likely':
            if M['grate'].get((k, fld), 0) < 0.5: continue
            hs = [h for h in G[k] if M['mrate'].get((h, fld), 0) >= 0.5]
        elif mode == 'actual_groups':          # 온 그룹 · 온 업체는 앎, 자리는 앞 기간 예상
            hs = [h for h in G[k] if h in n['by'] and OK(n['by'][h])]
        else:                                  # 'actual_pos' — 실제 자리까지(완전 상한)
            out += [n['by'][h] for h in G[k] if h in n['by'] and OK(n['by'][h])]; continue
        out += [M['pos'][(h, fld)] for h in hs if (h, fld) in M['pos']]
    return sorted(x for x in out if LO_W <= x <= HI_W)
def x_gap(n, net, d, by_mass):
    if len(net) < 2: return None
    best = None
    for a_, b_ in zip(net, net[1:]):
        s = (F(n, b_) - F(n, a_)) if by_mass else (b_ - a_)
        if best is None or s > best[0]: best = (s, b_)
    return best[1] - d
def x_low(n, net, d): return net[0] - d if net else None
FALLBACK = 99.05
def strat_value(M, n, name, d):
    if name == '99.05': return 99.05
    if name == '100.0': return 100.0
    if name == '고래': return n['sugg']
    kind, mode = name.split('|')
    net = predicted_net(M, n, mode)
    x = x_gap(n, net, d, False) if kind == '가-폭' else x_gap(n, net, d, True) if kind == '가-확률' else x_low(n, net, d)
    return FALLBACK if x is None else x
STRATS = [(f'{kd}|{md}', D_GAP if kd != '나' else D_LOW) for kd in ('가-폭', '가-확률', '나') for md in ('likely', 'actual_groups', 'actual_pos')]
def evaluate(ns, xs):
    num = [P(n, x) for n, x in zip(ns, xs)]; den = [n['B1'] for n in ns]
    return num, den
def pair_boot(ns, xa, xb, reps=2000, seed=SEED):
    pa = [P(n, x) for n, x in zip(ns, xa)]; pb = [P(n, x) for n, x in zip(ns, xb)]; bb = [n['B1'] for n in ns]; m = len(ns)
    if m < 2: return None
    r = random.Random(seed); vals = []
    for _ in range(reps):
        idx = [r.randrange(m) for _ in range(m)]; d = sum(bb[i] for i in idx)
        vals.append((sum(pa[i] for i in idx) - sum(pb[i] for i in idx)) / d)
    vals.sort(); full = (sum(pa) - sum(pb)) / sum(bb)
    return [round(full, 3), round(vals[int(reps * 0.025)], 3), round(vals[int(reps * 0.975) - 1], 3)]
S3 = {}
for cut in CUTS:
    train = [n for n in FN if n['day'] < cut]; test = [n for n in FN if n['day'] >= cut]
    M = learn(train)
    res = {}
    for name, dl in [('99.05', [0]), ('100.0', [0])] + STRATS:
        best = None
        for d in dl:
            xs = [strat_value(M, n, name, d) for n in train]
            num, den = evaluate(train, xs); r_ = sum(num) / sum(den)
            if best is None or r_ > best[0]: best = (r_, d)
        d = best[1]
        xt = [strat_value(M, n, name, d) for n in test]
        num, den = evaluate(test, xt)
        net_cnt = sum(1 for n in test if (strat_value(M, n, name, d) != FALLBACK) or name in ('99.05',))
        res[name] = dict(delta=d, train=round(best[0], 3), test=round(sum(num) / sum(den), 3), test_ci=boot_ratio(num, den),
                         x_q=q([x for x in xt if x is not None]), used_net=net_cnt,
                         vs_9905=pair_boot(test, xt, [99.05] * len(test)), vs_100=pair_boot(test, xt, [100.0] * len(test)))
    # 고래 제시값이 있는 뒤 기간 공고만(같은 공고 비교)
    gt = [n for n in test if n['sugg']]
    gres = {}
    for name in ['고래', '99.05', '100.0', '가-확률|likely', '나|likely', '가-확률|actual_groups', '나|actual_groups']:
        d = res[name]['delta'] if name in res else 0
        xs = [strat_value(M, n, name, d) for n in gt]
        num, den = evaluate(gt, xs)
        gres[name] = dict(n=len(gt), test=round(sum(num) / sum(den), 3) if den else None, ci=boot_ratio(num, den),
                          vs_golae=pair_boot(gt, xs, [n['sugg'] for n in gt]) if name != '고래' else None)
    # 그물이 실제로 만들어진 공고(올 만한 그룹으로 카드 2장 이상)만 따로
    netn = [n for n in test if len(predicted_net(M, n, 'likely')) >= 2]
    sub = {}
    for name in ['99.05', '100.0', '가-폭|likely', '가-확률|likely', '나|likely']:
        d = res[name]['delta']; xs = [strat_value(M, n, name, d) for n in netn]
        num, den = evaluate(netn, xs)
        sub[name] = dict(n=len(netn), test=round(sum(num) / sum(den), 3) if den else None, ci=boot_ratio(num, den),
                         vs_9905=pair_boot(netn, xs, [99.05] * len(netn)))
    likely_groups = {fld: sorted(k for k in G if M['grate'].get((k, fld), 0) >= 0.5) for fld in sorted(set(n['field'] for n in FN))}
    nets = {fld: [round(x, 3) for x in predicted_net(M, dict(field=fld, by={}, rng=2), 'likely')] for fld in likely_groups}
    S3[cut] = dict(train_n=len(train), test_n=len(test), strategies=res, golae_same=gres, net_only=sub, likely_groups=likely_groups, likely_nets=nets)
    print(cut, {k: (v['train'], v['test'], v['delta']) for k, v in res.items()})

json.dump(dict(meta=dict(notices=len(N), field_in=len(FN), cuts=CUTS, groups={k: len(v) for k, v in G.items()}, seed=SEED),
               groups=G1, competitors=C2, strategy=S3),
          open(os.path.join(outdir, 'r5.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1, default=str)
print('끝')
