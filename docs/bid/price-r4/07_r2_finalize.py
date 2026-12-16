# 입찰관리 price-r4 — 06_r2.py 결과를 저장소용으로 정리 + 그림(price-r2 07_finalize.py + 다섯 분야 합친 그림 3개)
# 실행: python 07_finalize.py <06 결과 폴더(*.tmp)> <저장소 results 폴더> <저장소 figs 폴더> <저장소 밖 대응표.json>
#   업체 해시(md5 앞 8자리 — 사업자번호를 되찾을 수 있음)를 「업체 G01…」로 바꾼다. 대응표는 저장소 밖에만 쓴다.
import sys, json, re, os
src, res_dir, fig_dir, map_path = sys.argv[1:5]
os.makedirs(res_dir, exist_ok=True); os.makedirs(fig_dir, exist_ok=True)
t_all = open(os.path.join(src, 'p_all.json.tmp'), encoding='utf-8').read()
t_pn = open(os.path.join(src, 'per_notice.json.tmp'), encoding='utf-8').read()
hs = sorted(set(re.findall(r'"([0-9a-f]{8})"', t_all + t_pn)))
old = json.load(open(map_path, encoding='utf-8')) if os.path.exists(map_path) else {}
codes = {h: old.get(h, {}).get('code') for h in hs}
used = {c for c in codes.values() if c}
k = 1
for h in hs:
    if not codes[h]:
        while 'G%02d' % k in used: k += 1
        codes[h] = 'G%02d' % k; used.add(codes[h])
for h in hs:
    t_all = t_all.replace('"' + h + '"', '"' + codes[h] + '"'); t_pn = t_pn.replace('"' + h + '"', '"' + codes[h] + '"')
json.dump({h: dict(old.get(h, {}), code=codes[h]) for h in hs}, open(map_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
open(os.path.join(res_dir, 'p_all.json'), 'w', encoding='utf-8', newline='\n').write(t_all)
open(os.path.join(res_dir, 'per_notice.json'), 'w', encoding='utf-8', newline='\n').write(t_pn)
d = json.loads(t_all)

# 그림: 분야별 x 곡선(ΣP ÷ Σ1/N) — 앞 기간 · 뒤 기간 · 무작위(뒤 기간) 기준선
NAMES = dict(cm='건설사업관리', design='설계', survey='측량', safety='안전점검', ugsafety='지하안전평가', pooled_main='다섯 분야 합침(주: 뒤 6개월)', pooled_aux='다섯 분야 합침(보조1: 뒤 12개월)', pooled_aux2='다섯 분야 합침(보조2: 뒤 18개월)')
def svg(fld, R):
    W, H, L, B, T, Rm = 760, 360, 56, 40, 34, 16
    items = sorted((float(k), v) for k, v in R['curve'].items())
    xs = [x for x, v in items]; tr = [v[0] for x, v in items]; te = [v[1] for x, v in items]
    ymax = max(2.5, max(tr + te) * 1.05)
    X = lambda x: L + (x - xs[0]) / (xs[-1] - xs[0]) * (W - L - Rm)
    Y = lambda y: T + (1 - y / ymax) * (H - T - B)
    o = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" font-family="sans-serif" font-size="11">' % (W, H, W, H),
         '<rect width="100%" height="100%" fill="#fff"/>',
         '<text x="%d" y="18" font-size="13" font-weight="700" fill="#1f2937">%s — 위치 x 별 낙찰 확률 합 ÷ 1/N 합 (앞 %d건 · 뒤 %d건)</text>' % (L, NAMES[fld], R['n_train'], R['n_test'])]
    for gy in [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]:
        if gy > ymax: break
        o.append('<line x1="%d" x2="%d" y1="%.1f" y2="%.1f" stroke="%s" stroke-width="1"/>' % (L, W - Rm, Y(gy), Y(gy), '#9ca3af' if gy == 1 else '#eef0f3'))
        o.append('<text x="%d" y="%.1f" text-anchor="end" fill="#6b7280">%.1f</text>' % (L - 6, Y(gy) + 4, gy))
    for gx in range(98, 103):
        if xs[0] <= gx <= xs[-1]:
            o.append('<line x1="%.1f" x2="%.1f" y1="%d" y2="%d" stroke="#eef0f3"/>' % (X(gx), X(gx), T, H - B))
            o.append('<text x="%.1f" y="%d" text-anchor="middle" fill="#6b7280">%d</text>' % (X(gx), H - B + 16, gx))
    for lo, hi, lab in [(xs[0], 99.3, '아래 꼬리'), (100.6, 101.9, '위 꼬리')]:
        o.append('<rect x="%.1f" y="%d" width="%.1f" height="%d" fill="#f3f4f6" opacity="0.6"/>' % (X(lo), T, X(hi) - X(lo), H - T - B))
        o.append('<text x="%.1f" y="%d" text-anchor="middle" fill="#9ca3af">%s</text>' % ((X(lo) + X(hi)) / 2, T + 12, lab))
    rr = R['random']['test']['ratio']
    o.append('<line x1="%d" x2="%d" y1="%.1f" y2="%.1f" stroke="#6b7280" stroke-dasharray="4 3"/>' % (L, W - Rm, Y(rr), Y(rr)))
    for vals, col, w in [(tr, '#2a78d6', 2), (te, '#e0662c', 2)]:
        pts = ' '.join('%.1f,%.1f' % (X(x), Y(v)) for x, v in zip(xs, vals) if v is not None)
        o.append('<polyline points="%s" fill="none" stroke="%s" stroke-width="%d"/>' % (pts, col, w))
    ly = H - 8
    for i, (col, lab, dash) in enumerate([('#2a78d6', '앞 기간', ''), ('#e0662c', '뒤 기간(평가)', ''), ('#6b7280', '무작위 99~101(뒤 기간) %.2f' % rr, '4 3')]):
        x0 = L + i * 200
        o.append('<line x1="%d" x2="%d" y1="%d" y2="%d" stroke="%s" stroke-width="2" %s/>' % (x0, x0 + 22, ly - 4, ly - 4, col, ('stroke-dasharray="%s"' % dash) if dash else ''))
        o.append('<text x="%d" y="%d" fill="#374151">%s</text>' % (x0 + 28, ly, lab))
    o.append('<text x="%d" y="%d" fill="#6b7280" text-anchor="end">x = 투찰 사정률(%%) · 1.0 = 1/N 과 같음</text>' % (W - Rm, T - 6))
    o.append('</svg>')
    return '\n'.join(o) + '\n'
for fld, R in d['results']['main'].items():
    if 'curve' in R:
        open(os.path.join(fig_dir, 'px_%s.svg' % fld), 'w', encoding='utf-8', newline='\n').write(svg(fld, R))
print('업체 코드', len(hs), '그림', [f for f in d['results']['main'] if 'curve' in d['results']['main'][f]])
for sp in ('main', 'aux', 'aux2'):
    open(os.path.join(fig_dir, 'px_pooled_%s.svg' % sp), 'w', encoding='utf-8', newline='\n').write(svg('pooled_' + sp, d['pooled'][sp]))
