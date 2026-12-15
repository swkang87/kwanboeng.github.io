# -*- coding: utf-8 -*-
"""price-r1 Q6 전략 백테스트 + Q7 우리 성적 (의존성 없음).

입력(저장소 밖에 둠 — 07_backtest.sql 의 「내보내기」 두 쿼리 결과):
  notices.txt  : 공고 한 줄 = 공고번호|분야|낙찰방식|개찰일|a(실제 사정률)|c(우리 뺀 정상 투찰 중 최저 사정률, 없으면 1000)|참여 수|우리 참여(0/1)|우리 사정률
                 (';' 또는 줄바꿈으로 구분)
  regulars.txt : 앞 기간 단골 한 줄 = 분야|낙찰방식|앞 기간 공고 수|업체(가린 값)|참여 수|투찰 사정률×100 목록(쉼표)
  x3           : ③ 빈 자리 값(분야별) — 07_backtest.sql 「③」 쿼리 결과를 --x3 cm=101.00,design=100.96 … 로 넘김

판정: 우리 사정률 x 로 넣었을 때 a ≤ x < c 이면 낙찰(경쟁사 투찰은 실제 그대로, 우리 실제 투찰은 뺌).
기대값 = Σ 1/(우리 포함 참여 수) — 무작위로 섰을 때 낙찰 기대.

사용: python 10_backtest.py notices.txt regulars.txt --cut 2026-06-14 --x3 cm=101.00,... --out results/q6.json
"""
import argparse, json, math, random

FIELDS = ['cm', 'design', 'survey', 'safety']
GRID = [round(9850 + i, 0) / 100 for i in range(0, 301)]   # 98.50 ~ 101.50
INNER = [x for x in GRID if 99 <= x <= 101]


def load_notices(path):
    txt = open(path, encoding='utf-8').read().replace('\n', ';')
    out = []
    for line in txt.split(';'):
        line = line.strip()
        if not line:
            continue
        p = line.split('|')
        out.append({'no': p[0], 'field': p[1], 'tier': p[2], 'day': p[3], 'a': float(p[4]), 'c': float(p[5]),
                    'bidders': int(p[6]), 'ours': p[7] == '1', 'our_rate': float(p[8]) if len(p) > 8 and p[8] else None})
    return out


def load_regulars(path):
    reg = {}
    for line in open(path, encoding='utf-8'):
        p = line.strip().split('|')
        if len(p) < 6:
            continue
        key = (p[0], p[1])
        n_train = int(p[2])
        rates = sorted(int(v) / 100 for v in p[5].split(',') if v)
        reg.setdefault(key, []).append({'pr': len(rates) / n_train, 'rates': rates})
    return reg


def wins(x, n):
    return 1 if n['a'] <= x < n['c'] else 0


def field_size(n):
    # 우리를 넣었을 때 참여 수(우리 실제 투찰이 있던 공고는 이미 bidders 에 들어 있음)
    return n['bidders'] if n['ours'] else n['bidders'] + 1


def best_fixed(train):
    best = None
    for x in INNER:
        w = sum(wins(x, n) for n in train)
        key = (w, -abs(x - 100))
        if best is None or key > best[0]:
            best = (key, x)
    return best[1], best[0][0]


def frac_lt(rates, lo, hi):
    # 단골 한 곳이 [lo, hi) 에 투찰한 비율
    if not rates:
        return 0.0
    return sum(1 for r in rates if lo <= r < hi) / len(rates)


def avoid_x(train_tier, regs):
    """④ 단골 회피 — 앞 기간 a 분포를 그대로 쓰고, x 아래 [a, x) 에 단골이 들어올 확률을 곱해 이길 확률이 가장 큰 x."""
    best = None
    for x in INNER:
        s = 0.0
        for n in train_tier:
            if not (n['a'] <= x):
                continue
            pwin = 1.0
            for r in regs:
                pwin *= 1 - r['pr'] * frac_lt(r['rates'], n['a'], x)
            s += pwin
        key = (s, -abs(x - 100))
        if best is None or key > best[0]:
            best = (key, x)
    return best[1], round(best[0][0], 2)


def boot(test, picks, reps=1000, seed=20261215):
    rnd = random.Random(seed)
    res = {k: [] for k in picks}
    for _ in range(reps):
        sample = [test[rnd.randrange(len(test))] for _ in test]
        e = sum(1 / field_size(n) for n in sample)
        for k, f in picks.items():
            w = sum(f(n) for n in sample)
            res[k].append(w / e if e else 0)
    ci = {}
    for k, v in res.items():
        v.sort()
        ci[k] = [round(v[int(0.025 * reps)], 2), round(v[int(0.975 * reps) - 1], 2)]
    return ci


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('notices')
    ap.add_argument('regulars')
    ap.add_argument('--cut', required=True)
    ap.add_argument('--x3', default='')
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    ns = load_notices(a.notices)
    regs = load_regulars(a.regulars)
    x3 = {k: float(v) for k, v in (kv.split('=') for kv in a.x3.split(',') if kv)}
    out = []
    for f in FIELDS:
        fn = [n for n in ns if n['field'] == f]
        train = [n for n in fn if n['day'] < a.cut]
        test = [n for n in fn if n['day'] >= a.cut]
        if not fn:
            continue
        x2, w2_train = best_fixed(train) if train else (100.0, 0)
        x4 = {}
        for tier in sorted({n['tier'] for n in fn}):
            tt = [n for n in train if n['tier'] == tier]
            rg = regs.get((f, tier))
            if rg and len(tt) >= 10:
                x4[tier] = {'x': avoid_x(tt, rg)[0], 'n_reg': len(rg), 'n_train': len(tt)}
        def s1(n):
            return max(0.0, min(n['c'], 101) - max(n['a'], 99)) / 2
        def s2(n):
            return wins(x2, n)
        def s3(n):
            return wins(x3.get(f, x2), n)
        def s4(n):
            return wins(x4[n['tier']]['x'], n) if n['tier'] in x4 else wins(x2, n)
        picks = {'s1': s1, 's2': s2, 's3': s3, 's4': s4}
        e = sum(1 / field_size(n) for n in test)
        row = {'field': f, 'n_all': len(fn), 'n_train': len(train), 'n_test': len(test),
               'x2': x2, 'w2_train': w2_train, 'x3': x3.get(f), 'x4': x4,
               'expect_test': round(e, 2),
               'wins_test': {k: round(sum(p(n) for n in test), 2) for k, p in picks.items()},
               'ci_ratio': boot(test, picks) if test else None}
        row['ratio_test'] = {k: (round(v / e, 2) if e else None) for k, v in row['wins_test'].items()}
        # 앞 기간 안에서 고른 값이 앞 기간에선 얼마였는지(과적합 크기를 보려고)
        e_tr = sum(1 / field_size(n) for n in train)
        row['train'] = {'expect': round(e_tr, 2), 'w2': w2_train, 'ratio_w2': round(w2_train / e_tr, 2) if e_tr else None}
        # Q7 우리 실제 — 전 기간
        mine = [n for n in fn if n['ours'] and n['our_rate'] is not None]
        ow = sum(1 for n in mine if n['a'] <= n['our_rate'] < n['c'])
        oe = sum(1 / n['bidders'] for n in mine)
        below = sum(1 for n in mine if n['our_rate'] < n['a'])
        row['ours'] = {'n': len(mine), 'wins': ow, 'expect': round(oe, 2), 'ratio': round(ow / oe, 2) if oe else None,
                       'below_floor': below, 'mean_rate': round(sum(n['our_rate'] for n in mine) / len(mine), 2) if mine else None}
        out.append(row)
    json.dump(out, open(a.out, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1)
    for r in out:
        print(r['field'], r['n_train'], r['n_test'], 'x2', r['x2'], 'x4', {k: v['x'] for k, v in r['x4'].items()},
              'E', r['expect_test'], 'W', r['wins_test'], 'CI', r['ci_ratio'], 'ours', r['ours'])


if __name__ == '__main__':
    main()


def loo_month(path, out):
    """보조 검증: 달 하나를 빼고 나머지 달로 ② 고정값을 정해 그 달에 넣어 보기(표본을 늘리려고). 미래 정보가 섞이므로 참고용."""
    ns = load_notices(path)
    res = []
    for f in FIELDS:
        fn = [n for n in ns if n['field'] == f]
        months = sorted({n['day'][:7] for n in fn})
        w = e = r1 = 0.0
        xs = []
        for m in months:
            tr = [n for n in fn if n['day'][:7] != m]
            te = [n for n in fn if n['day'][:7] == m]
            x, _ = best_fixed(tr)
            xs.append(x)
            w += sum(wins(x, n) for n in te)
            r1 += sum(max(0.0, min(n['c'], 101) - max(n['a'], 99)) / 2 for n in te)
            e += sum(1 / field_size(n) for n in te)
        res.append({'field': f, 'n': len(fn), 'months': len(months), 'wins_fixed': w, 'wins_random': round(r1, 2),
                    'expect': round(e, 2), 'ratio_fixed': round(w / e, 2) if e else None,
                    'ratio_random': round(r1 / e, 2) if e else None, 'x_range': [min(xs), max(xs)] if xs else None})
    json.dump(res, open(out, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1)
    for r in res:
        print(r)
