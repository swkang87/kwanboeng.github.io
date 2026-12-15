# 입찰관리 price-r1 — 그림(SVG) 만들기. 외부 패키지 없음.
# 쓰는 법: python 09_figs.py   (results/q2.json · results/q5.json 을 읽어 figs/*.svg 를 만든다)
#   q2.json = [{"field": "cm", "hist": [[bin, count], ...], ...}]   (06_analysis.sql Q2 첫 문장 결과)
#   q5.json = [{"field": "cm", "n": 123, "hist": {"99.50": 3, ...}}] (06_analysis.sql Q5 결과)
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
NAMES = {'cm': '건설사업관리(감리)', 'design': '설계', 'survey': '측량', 'safety': '안전점검'}


def bars(path, title, xs, ys, xlabel, ticks, color='#1b3a6b', mark=None):
    w, h, l, r, t, b = 760, 300, 50, 16, 34, 42
    pw, ph = w - l - r, h - t - b
    ymax = max(ys) if ys and max(ys) > 0 else 1
    n = len(xs)
    bw = pw / max(n, 1)
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" font-family="Malgun Gothic, sans-serif" font-size="11">',
           f'<rect width="{w}" height="{h}" fill="#fff"/>',
           f'<text x="{l}" y="20" font-size="13" font-weight="700" fill="#222">{title}</text>']
    for k in range(5):
        y = t + ph - ph * k / 4
        out.append(f'<line x1="{l}" x2="{w - r}" y1="{y:.1f}" y2="{y:.1f}" stroke="#e5e7eb"/>')
        out.append(f'<text x="{l - 6}" y="{y + 4:.1f}" text-anchor="end" fill="#666">{round(ymax * k / 4)}</text>')
    for i, (x, y) in enumerate(zip(xs, ys)):
        bh = ph * y / ymax
        out.append(f'<rect x="{l + i * bw:.2f}" y="{t + ph - bh:.2f}" width="{max(bw - 0.3, 0.6):.2f}" height="{bh:.2f}" fill="{color}"><title>{x}: {y}</title></rect>')
    for tv in ticks:
        if tv in xs:
            i = xs.index(tv)
            x = l + i * bw + bw / 2
            out.append(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{t + ph}" y2="{t + ph + 4}" stroke="#444"/>')
            out.append(f'<text x="{x:.1f}" y="{t + ph + 16}" text-anchor="middle" fill="#444">{tv}</text>')
    if mark is not None and mark in xs:
        i = xs.index(mark)
        x = l + i * bw + bw / 2
        out.append(f'<line x1="{x:.1f}" x2="{x:.1f}" y1="{t}" y2="{t + ph}" stroke="#c41e1e" stroke-dasharray="3 3"/>')
    out.append(f'<text x="{l + pw / 2}" y="{h - 8}" text-anchor="middle" fill="#444">{xlabel}</text>')
    out.append('</svg>')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(out))


def main():
    os.makedirs(os.path.join(HERE, 'figs'), exist_ok=True)
    q2 = json.load(open(os.path.join(HERE, 'results', 'q2.json'), encoding='utf-8'))
    for row in q2:
        hist = {float(b): c for b, c in (row.get('hist') or [])}
        xs = [round(96 + i * 0.25, 2) for i in range(29)]
        ys = [hist.get(x, 0) for x in xs]
        bars(os.path.join(HERE, 'figs', f"q2_{row['field']}.svg"), f"Q2 실제 사정률(예정가격÷기초금액) — {NAMES.get(row['field'], row['field'])} · {row['n']}건",
             [f'{x:.2f}' for x in xs], ys, '실제 사정률(%) · 0.25%p 칸', ['97.00', '98.00', '99.00', '100.00', '101.00', '102.00', '103.00'], '#0f4c5c', '100.00')
    q5 = json.load(open(os.path.join(HERE, 'results', 'q5.json'), encoding='utf-8'))
    for row in q5:
        hist = row.get('hist') or {}
        xs = [f'{99 + i / 100:.2f}' for i in range(201)]
        ys = [int(hist.get(x, 0)) for x in xs]
        bars(os.path.join(HERE, 'figs', f"q5_{row['field']}.svg"), f"Q5 경쟁사 투찰 사정률 밀집도(99~101, 0.01%p 칸) — {NAMES.get(row['field'], row['field'])} · 전체 {row['n']}건",
             xs, ys, '투찰 사정률(%) = 투찰금액 ÷ (기초금액 × 하한율)', ['99.00', '99.50', '100.00', '100.50', '101.00'], '#1b3a6b', '100.00')
    print('ok')


if __name__ == '__main__':
    main()
