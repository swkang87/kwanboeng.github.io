# 입찰관리 price-r5 — 덧붙임: ① 그룹 실제 낙찰 수가 「운」으로 설명되는지(푸아송) ② 같은 시각 투찰로 본 계열사 후보
# 실행: python 07_r5_extra.py <notices.txt> <groups.json> <r5.json 폴더> <price-r4 r3_raw.json>
# 출력: <폴더>/r5_extra.json(저장소용 — 후보는 C 코드만) · <폴더>/candidates_hash.json(저장소 밖 — 해시, 이름 조회용)
import sys, json, math, os
from collections import defaultdict, Counter
src, gfile, outdir, r4raw = sys.argv[1:5]
G = json.load(open(gfile, encoding='utf-8'))['groups']
GOF = {h: k for k, hs in G.items() for h in hs}
R5 = json.load(open(os.path.join(outdir, 'r5.json'), encoding='utf-8'))

def pois_sf(k, lam):          # P(X ≥ k)
    s = 0.0; t = math.exp(-lam)
    for i in range(k): s += t; t *= lam / (i + 1)
    return max(0.0, 1 - s)
def pois_ci(k, lo=0.025, hi=0.975):   # 정확 구간(이분법)
    def find(target, upper):
        a, b = 0.0, max(10.0, 5.0 * (k + 5))
        for _ in range(80):
            m = (a + b) / 2
            v = pois_sf(k, m) if not upper else (1 - pois_sf(k + 1, m))
            if (v < target) if not upper else (v > target): a = m
            else: b = m
        return (a + b) / 2
    return (find(lo, False) if k > 0 else 0.0, find(lo, True))
luck = {}
for k, g in R5['groups'].items():
    w = g['per_group']['wins']; e = g['per_group']['expected']; mp = g['per_group']['sumP']
    lo, hi = pois_ci(w)
    luck[k] = dict(wins=w, expected_1N=e, expected_model=mp, ratio_1N=round(w / e, 3), ratio_model=round(w / mp, 3),
                   ci_ratio_1N=[round(lo / e, 2), round(hi / e, 2)], p_one_sided_vs_model=round(pois_sf(w, mp), 4),
                   p_bonferroni7=round(min(1, 7 * pois_sf(w, mp)), 4))
print(json.dumps(luck, ensure_ascii=False))

# 같은 시각 투찰 — 그룹 업체와 10분 안 비율이 높은 「명단 밖」 업체
N = []
for line in open(src, encoding='utf-8'):
    f = line.rstrip('\n').split('|')
    if len(f) < 11 or not f[10]: continue
    at = {}
    for b in f[10].split(';'):
        h, r, o, t = b.split(':')
        if o != '1' and t: at[h] = int(t)
    N.append(at)
co = defaultdict(list)
for at in N:
    gm = [h for h in at if h in GOF]
    for h in gm:
        for x, t in at.items():
            if x == h or GOF.get(x) == GOF[h]: continue
            co[(h, x)].append(abs(at[h] - t))
cand = []
for (h, x), ts in co.items():
    if len(ts) < 15: continue
    s = sum(1 for t in ts if t <= 600) / len(ts)
    if s >= 0.3: cand.append(dict(member=h, other=x, other_in_group=GOF.get(x), n=len(ts), share_10min=round(s, 3)))
cand.sort(key=lambda c: -c['share_10min'])
# price-r4 같은 시각 무리(10분 비율 ≥ 0.5)와 명단 겹침
raw = json.load(open(r4raw, encoding='utf-8'))
off = []
for o in raw['office']:
    mem = o['members']; ing = sorted(set(GOF[h] for h in mem if h in GOF))
    off.append(dict(size=len(mem), notices=o['notices'], in_groups=ing, outside=sum(1 for h in mem if h not in GOF), win_ratio=o['win_ratio'], members=mem))
cmap = {}
for c in cand:
    if c['other'] not in GOF: cmap.setdefault(c['other'], 'C%02d' % (len(cmap) + 1))
for o in off:
    for h in o['members']:
        if h not in GOF: cmap.setdefault(h, 'C%02d' % (len(cmap) + 1))
mcode = {h: k + 'abcdefgh'[i] for k, hs in G.items() for i, h in enumerate(hs)}
code = lambda h: mcode.get(h) or cmap.get(h)
out = dict(luck=luck,
           candidates=[dict(member=code(c['member']), other=code(c['other']), other_in_group=c['other_in_group'], n=c['n'], share_10min=c['share_10min']) for c in cand],
           r4_office=[dict(size=o['size'], notices=o['notices'], in_groups=o['in_groups'], outside=o['outside'], win_ratio=o['win_ratio'],
                           members=[code(h) for h in o['members']]) for o in off])
json.dump(out, open(os.path.join(outdir, 'r5_extra.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump({v: k for k, v in cmap.items()}, open(os.path.join(outdir, 'candidates_hash.json'), 'w', encoding='utf-8'), indent=1)
print(json.dumps(out['candidates'], ensure_ascii=False)); print(json.dumps(out['r4_office'], ensure_ascii=False))
