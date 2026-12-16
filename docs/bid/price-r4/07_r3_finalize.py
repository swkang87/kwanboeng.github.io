# 입찰관리 price-r4(price-r3 와 같음) — 업체 해시 → F 코드, 그림 3개, 저장소에 둘 결과(results/r3.json)
# 실행: python 07_r3_finalize.py <r3_raw.json> <notices.txt> <저장소 results 폴더> <저장소 figs 폴더> <저장소 밖 대응표 json>
#   대응표(해시 → F 코드)는 저장소 밖에만. 이름은 08_names.sql 결과로 저장소 밖에서 붙인다.
import sys, json, re, os
from collections import Counter
raw_p, notices_p, res_dir, fig_dir, map_p = sys.argv[1:6]
os.makedirs(res_dir, exist_ok=True); os.makedirs(fig_dir, exist_ok=True)
txt = open(raw_p, encoding='utf-8').read()
cnt = Counter()
for line in open(notices_p, encoding='utf-8'):
    f = line.rstrip('\n').split('|')
    if len(f) >= 11 and f[10]:
        for b in f[10].split(';'): cnt[b.split(':')[0]] += 1
hs = sorted(set(re.findall(r'(?<![0-9a-f])[0-9a-f]{8}(?![0-9a-f])', txt)) & set(cnt), key=lambda h: (-cnt[h], h))
code = {h: 'F%03d' % (i + 1) for i, h in enumerate(hs)}
def sub(s): return re.sub(r'(?<![0-9a-f])[0-9a-f]{8}(?![0-9a-f])', lambda m: code.get(m.group(0), m.group(0)), s)
d = json.loads(sub(txt))
# 공고번호 · 날짜 줄(두 회사 같이 들어간 공고 목록)은 저장소에 두지 않는다
d['pair']['both'].pop('rows', None)
json.dump(d, open(os.path.join(res_dir, 'r3.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump(dict(code=code, bids=dict(cnt)), open(map_p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('코드', len(code))

# ── 그림(SVG, 의존성 없음) ──
def svg(w, h, body): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" font-family="sans-serif" font-size="11">{body}</svg>'
def bars(x0, y0, w, h, hist, lo, hi, step, title, color):
    keys = [round(lo + step * k, 2) for k in range(int(round((hi - lo) / step)))]
    vals = [hist.get(str(k), hist.get(k, 0)) for k in keys]
    for k in list(hist):
        pass
    m = max(vals) or 1; bw = w / len(keys); o = [f'<text x="{x0}" y="{y0 - 6}" font-weight="bold">{title}</text>',
        f'<line x1="{x0}" y1="{y0 + h}" x2="{x0 + w}" y2="{y0 + h}" stroke="#999"/>']
    for i, v in enumerate(vals):
        bh = h * v / m; o.append(f'<rect x="{x0 + i * bw:.1f}" y="{y0 + h - bh:.1f}" width="{bw - 1:.1f}" height="{bh:.1f}" fill="{color}"><title>{keys[i]}~: {v}</title></rect>')
    zx = x0 + w * (0 - lo) / (hi - lo)
    o.append(f'<line x1="{zx:.1f}" y1="{y0}" x2="{zx:.1f}" y2="{y0 + h}" stroke="#c00" stroke-dasharray="3,3"/>')
    for t in (lo, 0, hi):
        o.append(f'<text x="{x0 + w * (t - lo) / (hi - lo):.1f}" y="{y0 + h + 14}" text-anchor="middle">{t:+.2f}</text>')
    o.append(f'<text x="{x0 + w}" y="{y0 - 6}" text-anchor="end" fill="#666">최대 {m}</text>')
    return ''.join(o)
pm = d['pair']['_merged']
def hconv(h): return {str(round(float(k), 2)): v for k, v in h.items()}
body = (bars(40, 30, 620, 110, hconv(pm['hist_vs_ours']), -1.0, 1.0, 0.05, '두 회사(합침) 투찰 − 우리 투찰 (0.05 칸, 빨간 선 = 우리)', '#4e79a7')
        + bars(40, 190, 620, 110, hconv(pm['hist_vs_sugg']), -1.0, 1.0, 0.05, '두 회사(합침) 투찰 − 고래 제시값', '#f28e2b')
        + bars(40, 350, 620, 110, hconv(pm['hist_vs_a']), -3.0, 3.0, 0.1, '두 회사(합침) 투찰 − 실제 사정률 a (0.1 칸, 왼쪽 = 하한 미달)', '#59a14f'))
open(os.path.join(fig_dir, 'pair_diff.svg'), 'w', encoding='utf-8').write(svg(700, 490, body))
# δ 곡선(제시값 + δ)
def line_chart(x0, y0, w, h, series, xs, title, ymin, ymax):
    o = [f'<text x="{x0}" y="{y0 - 6}" font-weight="bold">{title}</text>', f'<rect x="{x0}" y="{y0}" width="{w}" height="{h}" fill="none" stroke="#ccc"/>']
    X = lambda v: x0 + w * (v - xs[0]) / (xs[-1] - xs[0]); Y = lambda v: y0 + h - h * (v - ymin) / (ymax - ymin)
    o.append(f'<line x1="{x0}" y1="{Y(1):.1f}" x2="{x0 + w}" y2="{Y(1):.1f}" stroke="#999" stroke-dasharray="4,3"/>')
    o.append(f'<line x1="{X(0):.1f}" y1="{y0}" x2="{X(0):.1f}" y2="{y0 + h}" stroke="#c00" stroke-dasharray="3,3"/>')
    for name, ys, col in series:
        pts = ' '.join(f'{X(x):.1f},{Y(max(ymin, min(ymax, y))):.1f}' for x, y in zip(xs, ys) if y is not None)
        o.append(f'<polyline points="{pts}" fill="none" stroke="{col}" stroke-width="1.6"/>')
    for t in (xs[0], 0, xs[-1]): o.append(f'<text x="{X(t):.1f}" y="{y0 + h + 14}" text-anchor="middle">{t:+.2f}</text>')
    for t in (ymin, 1, ymax): o.append(f'<text x="{x0 - 4}" y="{Y(t) + 4:.1f}" text-anchor="end">{t:.1f}</text>')
    lx = x0 + 8
    for i, (name, ys, col) in enumerate(series):
        o.append(f'<rect x="{lx}" y="{y0 + 8 + i * 14}" width="10" height="3" fill="{col}"/><text x="{lx + 14}" y="{y0 + 12 + i * 14}">{name}</text>')
    return ''.join(o)
body = ''
for i, nm in enumerate(('main', 'aux')):
    c = d['strategy'][nm]['sugg']['curve']; xs = sorted(float(k) for k in c)
    tr = [c[str(x) if str(x) in c else repr(x)][0] for x in xs]; te = [c[str(x) if str(x) in c else repr(x)][1] for x in xs]
    lab = '주: 앞 ~2026-06-14 / 뒤 6개월' if nm == 'main' else '보조: 앞 ~2025-12-14 / 뒤 12개월'
    body += line_chart(50, 30 + i * 220, 620, 170, [('앞 기간', tr, '#4e79a7'), ('뒤 기간', te, '#f28e2b')], xs, f'고래 제시값 + δ 의 배율 — {lab}', 0.6, 2.0)
open(os.path.join(fig_dir, 'sugg_delta.svg'), 'w', encoding='utf-8').write(svg(700, 470, body))
# 아래 꼬리 무리: 맨 아래일 때 / 아닐 때 투찰 사정률(10·25·50·75·90%)
G = d['lowtail']['groups']; keys = list(G)
o = ['<text x="10" y="18" font-weight="bold">아래 꼬리 무리 — 투찰 사정률 (파랑 = 그 공고 맨 아래일 때, 회색 = 아닐 때 · 굵은 막대 25~75% · 가는 선 10~90% · 점 = 중앙값)</text>']
x0, w, lo, hi = 150, 520, 98.0, 102.0; X = lambda v: x0 + w * (v - lo) / (hi - lo)
for i, k in enumerate(keys):
    y = 50 + i * 40; o.append(f'<text x="{x0 - 8}" y="{y + 8}" text-anchor="end">{k} ({G[k]["lowest"]}/{G[k]["n"]})</text>')
    for j, (qq, col) in enumerate(((G[k]['rate_low'], '#4e79a7'), (G[k]['rate_notlow'], '#aaa'))):
        if not qq: continue
        yy = y + j * 12
        o.append(f'<line x1="{X(qq[0]):.1f}" y1="{yy}" x2="{X(qq[4]):.1f}" y2="{yy}" stroke="{col}"/>')
        o.append(f'<rect x="{X(qq[1]):.1f}" y="{yy - 3}" width="{max(1, X(qq[3]) - X(qq[1])):.1f}" height="6" fill="{col}"/>')
        o.append(f'<circle cx="{X(qq[2]):.1f}" cy="{yy}" r="3" fill="#000"/>')
yb = 50 + len(keys) * 40
for t in (98, 99, 100, 101, 102): o.append(f'<line x1="{X(t):.1f}" y1="40" x2="{X(t):.1f}" y2="{yb}" stroke="#eee"/><text x="{X(t):.1f}" y="{yb + 14}" text-anchor="middle">{t}</text>')
open(os.path.join(fig_dir, 'lowtail.svg'), 'w', encoding='utf-8').write(svg(700, yb + 30, ''.join(o)))
print('그림 3')
